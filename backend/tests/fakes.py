"""A scripted stand-in for the Groq provider so the test-suite never calls a
paid API. It inspects the prompt to decide which task is being asked for and
records every call so tests can assert on the prompts that were sent."""

import json


class FakeProvider:
    name = "fake"

    def __init__(self):
        self.calls = []
        self.fail = False
        self.fail_stream_after = None  # number of deltas before raising
        self.chat_reply = None
        self.title = "Python Decorators Explained"
        self.memories = None

    # helpers -------------------------------------------------------------
    def calls_for(self, kind):
        return [c for c in self.calls if c["kind"] == kind]

    @staticmethod
    def _kind(messages, json_mode):
        text = "\n".join(m["content"] for m in messages)
        if "Analyze the emotional tone" in text:
            return "mood"
        if "Write a short, specific title" in text:
            return "title"
        if "long-term memory" in text:
            return "memory"
        if "Write dense notes" in text:
            return "notes"
        if "Summarise the conversation" in text:
            return "summary"
        if "Analyse the conversation" in text:
            return "insights"
        return "chat"

    def _reply(self, kind, messages):
        last = messages[-1]["content"]
        if kind == "mood":
            return "happy" if "love" in last.lower() or "great" in last.lower() else "neutral"
        if kind == "title":
            return self.title
        if kind == "memory":
            if self.memories is not None:
                return json.dumps({"memories": self.memories})
            found = []
            section = last.split("USER messages:", 1)[-1].split("Return JSON", 1)[0].lower()
            if "my name is" in section:
                found.append({"content": "User's name is Asha", "category": "personal",
                              "importance": 5})
            if "rust" in section:
                found.append({"content": "User is learning Rust", "category": "goal",
                              "importance": 4})
            return json.dumps({"memories": found})
        if kind == "notes":
            return "Notes: " + last[-200:]
        if kind == "summary":
            return "```json\n" + json.dumps({
                "overview": "The user asked about Python decorators and got examples.",
                "key_points": ["Decorators wrap functions", "functools.wraps keeps metadata"],
                "important_details": ["@lru_cache example"],
                "conclusions": ["Use functools.wraps"],
                "open_questions": [],
            }) + "\n```"
        if kind == "insights":
            return json.dumps({
                "main_topic": "Python decorators",
                "user_intent": "Learn to write decorators",
                "subtopics": ["closures", "functools.wraps"],
                "key_points": ["Decorators are higher-order functions"],
                "conclusions": ["Always use wraps"],
                "direction": "From basics towards caching decorators",
                "tone": "curious",
            })
        if self.chat_reply:
            return self.chat_reply
        if "DOCUMENT EXCERPTS" in last:
            return "According to the document, the warranty lasts 24 months [1]."
        return "Here is a helpful answer about: " + last[:60]

    # provider API --------------------------------------------------------
    def complete(self, model, messages, temperature, max_tokens, json_mode):
        kind = self._kind(messages, json_mode)
        self.calls.append({"kind": kind, "messages": messages, "model": model,
                           "json_mode": json_mode, "stream": False})
        if self.fail:
            raise RuntimeError("provider down")
        text = self._reply(kind, messages)
        return text, {"prompt_tokens": 50, "completion_tokens": 20, "total_tokens": 70}

    def stream(self, model, messages, temperature, max_tokens):
        kind = self._kind(messages, False)
        self.calls.append({"kind": kind, "messages": messages, "model": model,
                           "json_mode": False, "stream": True})
        if self.fail:
            raise RuntimeError("provider down")
        text = self._reply(kind, messages)
        words = text.split(" ")
        for i, word in enumerate(words):
            if self.fail_stream_after is not None and i >= self.fail_stream_after:
                raise RuntimeError("connection dropped")
            yield "delta", word + (" " if i < len(words) - 1 else "")
        yield "usage", {"prompt_tokens": 80, "completion_tokens": len(words),
                        "total_tokens": 80 + len(words)}
