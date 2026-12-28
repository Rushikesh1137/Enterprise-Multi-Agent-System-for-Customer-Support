from functools import lru_cache
from langchain_aws import ChatBedrock
from langchain_core.messages import SystemMessage, HumanMessage
from app.config import settings
from app.services.aws_client import bedrock_runtime_client

@lru_cache(maxsize=1)
def chat_model():
    return ChatBedrock(model_id=settings.bedrock_chat_model, 
                       client=bedrock_runtime_client(),
                       region_name=settings.aws_region, 
                       model_kwargs={'temperature': 0})

def _text_from_content(content):
    """Convert a LangChain message content value into text."""
    if isinstance(content, str):
        return content

    if isinstance(content, list):
        return ''.join(
            item.get('text', '')
            for item in content
            if isinstance(item, dict)
        )

    return str(content)


def respond(system, question):
    output = chat_model().invoke([
        SystemMessage(content=system),
        HumanMessage(content=question),
    ]).content

    return _text_from_content(output)


def respond_stream(system, question):
    """Yield Bedrock response text chunks as they are generated."""
    messages = [
        SystemMessage(content=system),
        HumanMessage(content=question),
    ]

    for chunk in chat_model().stream(messages):
        text = _text_from_content(chunk.content)

        if text:
            yield text