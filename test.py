from app.db import init
from app.services.llm import respond

output = respond("You are a helpful assistant.", "what is the capital of france?")

print("Response:",output)

