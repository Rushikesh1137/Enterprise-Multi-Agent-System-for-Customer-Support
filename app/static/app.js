let thread = null;

const chat = document.querySelector('#chat');
const events = document.querySelector('#events');
const approval = document.querySelector('#approval');

function bubble(text, cls) {
    const element = document.createElement('div');
    element.className = 'bubble ' + cls;
    element.textContent = text;
    chat.append(element);
    chat.scrollTop = chat.scrollHeight;
    return element;
}

async function refresh() {
    if (!thread) return;

    const response = await fetch(
        '/api/events/' + encodeURIComponent(thread)
    );
    const rows = await response.json();

    events.replaceChildren();

    rows.forEach((row) => {
        const element = document.createElement('div');
        element.className = 'event';

        const name = document.createElement('b');
        name.textContent = row.kind;

        const detail = document.createElement('small');
        detail.textContent = JSON.stringify(row.detail);

        element.append(name, detail);
        events.append(element);
    });
}

function render(result) {
    thread = result.thread_id;

    if (result.status === 'approval_required') {
        approval.classList.remove('hidden');
        document.querySelector('#approvalText').textContent =
            'Order ' + result.approval.order_id +
            ' · $' + result.approval.amount +
            ' · ' + result.approval.reason;

        bubble(
            'A human reviewer must approve this refund.',
            'ai'
        );
    } else {
        approval.classList.add('hidden');
        bubble(result.answer, 'ai');
    }

    refresh();
}

function processSseBlock(block, aiBubble) {
    let eventName = 'message';
    let data = '';

    for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
            data += line.slice(5).trimStart() + '\n';
        }
    }

    if (!data.trim()) return false;

    const payload = JSON.parse(data.trim());

    if (eventName === 'thread') {
        thread = payload.thread_id;
        return false;
    }

    if (eventName === 'token') {
        aiBubble.textContent += payload.text;
        chat.scrollTop = chat.scrollHeight;
        return false;
    }

    if (eventName === 'approval_required') {
        approval.classList.remove('hidden');
        document.querySelector('#approvalText').textContent =
            'Order ' + payload.approval.order_id +
            ' · $' + payload.approval.amount +
            ' · ' + payload.approval.reason;

        aiBubble.textContent =
            'A human reviewer must approve this refund.';

        refresh();
        return true;
    }

    if (eventName === 'done') {
        if (payload.status === 'completed') {
            aiBubble.textContent = payload.answer;
        }

        refresh();
        return true;
    }

    if (eventName === 'error') {
        throw new Error(payload.message || 'Streaming failed');
    }

    return false;
}

async function streamChat(question) {
    const response = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            question,
            thread_id: thread,
        }),
    });

    if (!response.ok) {
        const error = await response.json();
        throw new Error(
            typeof error.detail === 'string'
                ? error.detail
                : 'Request failed'
        );
    }

    if (!response.body) {
        throw new Error('Streaming is not supported by this browser');
    }

    const aiBubble = bubble('', 'ai');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    let buffer = '';
    let finalized = false;

    try {
        while (true) {
            const { done, value } = await reader.read();

            if (done) break;

            buffer += decoder.decode(value, { stream: true });

            const blocks = buffer.split(/\r?\n\r?\n/);
            buffer = blocks.pop();

            for (const block of blocks) {
                if (block) {
                    finalized =
                        processSseBlock(block, aiBubble) ||
                        finalized;
                }
            }
        }

        buffer += decoder.decode();

        if (buffer.trim()) {
            finalized =
                processSseBlock(buffer, aiBubble) ||
                finalized;
        }

        if (!finalized) {
            throw new Error('Stream ended without a final response');
        }
    } finally {
        reader.releaseLock();
    }
}

document.querySelector('#form').addEventListener(
    'submit',
    async (event) => {
        event.preventDefault();

        const input = document.querySelector('#question');
        const question = input.value.trim();

        if (!question) return;

        input.value = '';
        bubble(question, 'user');

        try {
            await streamChat(question);
        } catch (error) {
            bubble('Error: ' + error.message, 'ai');
        }
    }
);

async function decide(approved) {
    try {
        const response = await fetch('/api/approve', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                thread_id: thread,
                approved,
            }),
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.detail || 'Approval failed'
            );
        }

        render(data);
    } catch (error) {
        bubble('Error: ' + error.message, 'ai');
    }
}

document.querySelector('#yes').onclick = () => decide(true);
document.querySelector('#no').onclick = () => decide(false);

document.querySelector('#new').onclick = () => {
    thread = null;
    approval.classList.add('hidden');
    chat.replaceChildren();
    events.textContent = 'Agent events will appear here.';
    bubble('New case started. Enter an order number.', 'ai');
};