import httpx

from app.config import settings
from app.db import get_client

# https://openrouter.ai/docs/api/api-reference/chat/create-a-chat-completion
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"


def name(person: dict) -> str:
    return person["display_name"] or person["email"]


def ask_ai(project_id: str, question: str) -> str:
    db = get_client()

    project = db.table("projects").select("name, description, due_date").eq("id", project_id).single().execute().data
    tasks = (
        db.table("tasks")
        .select("title, status, due_date, assignee:profiles!tasks_assignee_id_fkey(display_name, email)")
        .eq("project_id", project_id)
        .execute()
        .data
    )
    chat = (
        db.table("project_messages")
        .select("content, is_ai, created_at, sender:profiles!project_messages_sender_id_fkey(display_name, email)")
        .eq("project_id", project_id)
        .order("created_at", desc=True)
        .limit(30)
        .execute()
        .data
    )

    lines = [f"Project: {project['name']} (due {project['due_date'] or 'no date'})", project["description"], "", "Tasks:"]
    for t in tasks:
        who = name(t["assignee"]) if t["assignee"] else "nobody"
        lines.append(f"- {t['title']} [{t['status']}] assigned to {who}, due {t['due_date'] or 'no date'}")

    lines += ["", "Recent chat, oldest first:"]
    for msg in reversed(chat):
        who = "AI" if msg["is_ai"] else name(msg["sender"])
        lines.append(f"{who}: {msg['content']}")

    res = httpx.post(
        OPENROUTER_URL,
        headers={"Authorization": f"Bearer {settings.openrouter_api_key}"},
        json={
            "model": settings.openrouter_model,
            "messages": [
                {
                    "role": "system",
                    "content": "You're the AI in a small student team's project chat, people tag you with @ai. "
                    "Answer short and plain using only the project info below, and if it's not in there say you don't know. "
                    "The chat shows raw text, so no markdown, no bold or headers, plain dashes for lists are fine. "
                    "If they just say @ai with no real question, give a quick catch up on where the project is at.\n\n"
                    + "\n".join(lines),
                },
                {"role": "user", "content": question},
            ],
        },
        timeout=30,
    )
    res.raise_for_status()
    return res.json()["choices"][0]["message"]["content"].replace("**", "").strip()[:2000]
