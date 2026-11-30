﻿"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

type Person = {
    id: string;
    email: string;
    display_name: string | null;
};

type Message = {
    id: string;
    project_id: string;
    sender_id: string;
    content: string;
    is_ai: boolean;
    created_at: string;
    sender: Person;
};

type Mention = {
    name: string;
    color: string;
};

const AI: Mention = { name: "ai", color: "border-uf-orange text-uf-orange" };

const COLORS = [
    "border-blue-500 text-blue-600",
    "border-green-500 text-green-600",
    "border-purple-500 text-purple-600",
    "border-pink-500 text-pink-600",
    "border-teal-500 text-teal-600",
    "border-red-500 text-red-600",
];

function nameOf(person: Person) {
    return person.display_name || person.email.split("@")[0];
}

function mentionsAi(text: string) {
    return /(^|\s)@ai\b/i.test(text);
}

function escapeRegex(text: string) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export default function TeamChat({
    projectId,
}: {
    projectId: string;
}) {
    const [open, setOpen] = useState(false);
    const [messages, setMessages] = useState<Message[]>([]);
    const [people, setPeople] = useState<Mention[]>([]);
    const [draft, setDraft] = useState("");
    const [sending, setSending] = useState(false);
    const [error, setError] = useState("");
    const [me, setMe] = useState<Person | null>(null);
    const [seenAt, setSeenAt] = useState(0);
    const bottomRef = useRef<HTMLDivElement>(null);

    const loadMessages = useCallback(async () => {
        try {
            const data = await api<Message[]>(
                `/projects/${projectId}/messages`
            );
            setMessages(data);
            setError("");
        } catch (e) {
            setError(
                e instanceof Error ? e.message : "Could not load messages"
            );
        }
    }, [projectId]);

    useEffect(() => {
        api<{ user: Person }[]>(`/projects/${projectId}/members`)
            .then((members) =>
                setPeople(
                    members.map((m, i) => ({
                        name: nameOf(m.user),
                        color: COLORS[i % COLORS.length],
                    }))
                )
            )
            .catch(() => setPeople([]));
    }, [projectId]);

    useEffect(() => {
        api<Person>("/me").then(setMe).catch(() => setMe(null));
    }, []);

    const seenKey = `chat-seen-${projectId}`;

    // remembered per browser, first visit starts from now so old history isn't "missed"
    useEffect(() => {
        let saved = Date.now();
        try {
            saved = Number(localStorage.getItem(seenKey)) || saved;
            localStorage.setItem(seenKey, String(saved));
        } catch {}
        setSeenAt(saved);
    }, [seenKey]);

    const newest = messages[messages.length - 1];

    useEffect(() => {
        if (!open || !newest) return;
        const time = new Date(newest.created_at).getTime();
        setSeenAt(time);
        try {
            localStorage.setItem(seenKey, String(time));
        } catch {}
    }, [open, newest, seenKey]);

    const missed = open || !me
        ? []
        : messages.filter(
              (m) =>
                  (m.is_ai || m.sender_id !== me.id) &&
                  new Date(m.created_at).getTime() > seenAt
          );
    const pinged =
        !!me &&
        missed.some(
            (m) =>
                !m.is_ai &&
                new RegExp(`@${escapeRegex(nameOf(me))}\\b`, "i").test(m.content)
        );

    // ai is "typing" if the newest message asked it something in the last minute
    const last = messages[messages.length - 1];
    const aiTyping =
        !!last &&
        !last.is_ai &&
        mentionsAi(last.content) &&
        Date.now() - new Date(last.created_at).getTime() < 60000;

    useEffect(() => {
        void loadMessages();

        const interval = window.setInterval(() => {
            void loadMessages();
        }, aiTyping ? 1500 : 4000);

        return () => window.clearInterval(interval);
    }, [loadMessages, aiTyping]);

    useEffect(() => {
        bottomRef.current?.scrollIntoView();
    }, [messages.length, aiTyping, open]);

    const mentions = [AI, ...people];

    const typedMention = draft.match(/(^|\s)@([^@\s]*)$/);
    const suggestions = typedMention
        ? mentions.filter((m) =>
              m.name.toLowerCase().startsWith(typedMention[2].toLowerCase())
          )
        : [];

    function pickMention(m: Mention) {
        setDraft(draft.replace(/@[^@\s]*$/, `@${m.name} `));
    }

    function renderContent(text: string) {
        // longest names first so "@Ann Lee" wins over "@Ann"
        const names = mentions
            .map((m) => m.name)
            .sort((a, b) => b.length - a.length)
            .map(escapeRegex);
        const parts = text.split(new RegExp(`(@(?:${names.join("|")}))\\b`, "i"));

        return parts.map((part, i) => {
            const m = mentions.find(
                (m) => `@${m.name}`.toLowerCase() === part.toLowerCase()
            );
            if (!m) return part;

            return (
                <span
                    key={i}
                    className={`rounded-full border px-1.5 font-medium ${m.color}`}
                >
                    {part}
                </span>
            );
        });
    }

    async function sendMessage(e: FormEvent) {
        e.preventDefault();

        if (suggestions.length > 0) {
            pickMention(suggestions[0]);
            return;
        }

        const content = draft.trim();

        if (!content || sending) return;

        setSending(true);
        setError("");
        setDraft("");

        try {
            const sent = await api<Message>(
                `/projects/${projectId}/messages`,
                {
                    method: "POST",
                    body: JSON.stringify({ content }),
                }
            );

            setMessages((prev) => [...prev, sent]);
        } catch (e) {
            setDraft(content);
            setError(
                e instanceof Error ? e.message : "Could not send message"
            );
        } finally {
            setSending(false);
        }
    }

    return (
        <div className="fixed bottom-6 right-6 z-50">
            {open && (
                <div className="mb-3 flex h-[450px] w-[min(360px,calc(100vw-3rem))] flex-col overflow-hidden rounded-md border bg-white shadow-xl">

                    <div className="flex items-center justify-between bg-uf-blue p-4 text-white">
                        <h2 className="font-semibold">Team Chat</h2>
                        <button
                            onClick={() => setOpen(false)}
                            className="text-sm"
                            aria-label="Close chat"
                        >
                            Close
                        </button>
                    </div>

                    <div className="flex-1 space-y-4 overflow-y-auto p-4">
                        {messages.length === 0 ? (
                            <p className="text-center text-sm text-gray-500">
                                No messages yet. Start the conversation!
                            </p>
                        ) : (
                            messages.map((message) => (
                                <div key={message.id}>
                                    <div className="flex flex-wrap items-baseline gap-2">
                                        {message.is_ai ? (
                                            <span className="rounded bg-uf-orange px-1.5 text-xs font-semibold text-white">
                                                AI
                                            </span>
                                        ) : (
                                            <span className="text-sm font-semibold">
                                                {message.sender?.display_name ||
                                                    message.sender?.email ||
                                                    "Unknown user"}
                                            </span>
                                        )}

                                        <span className="text-xs text-gray-400">
                                            {new Date(
                                                message.created_at
                                            ).toLocaleTimeString([], {
                                                hour: "numeric",
                                                minute: "2-digit",
                                            })}
                                        </span>
                                    </div>

                                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-700">
                                        {renderContent(message.content)}
                                    </p>
                                </div>
                            ))
                        )}

                        {aiTyping && (
                            <div className="flex items-center gap-2">
                                <span className="rounded bg-uf-orange px-1.5 text-xs font-semibold text-white">
                                    AI
                                </span>
                                <span className="animate-pulse text-sm text-gray-500">
                                    typing...
                                </span>
                            </div>
                        )}

                        <div ref={bottomRef} />
                    </div>

                    {error && (
                        <p className="px-3 text-xs text-red-600">
                            {error}
                        </p>
                    )}

                    {suggestions.length > 0 && (
                        <div className="flex flex-wrap gap-1 border-t px-3 pt-2">
                            {suggestions.map((m) => (
                                <button
                                    key={m.name}
                                    type="button"
                                    onClick={() => pickMention(m)}
                                    className={`rounded-full border px-2 text-sm ${m.color}`}
                                >
                                    @{m.name}
                                </button>
                            ))}
                        </div>
                    )}

                    <form
                        onSubmit={sendMessage}
                        className="flex gap-2 border-t p-3"
                    >
                        <input
                            className="min-w-0 flex-1 rounded-lg border p-2 text-sm"
                            placeholder="Write a message, @ someone or @ai"
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            maxLength={2000}
                            disabled={sending}
                        />

                        <button
                            type="submit"
                            disabled={sending || !draft.trim()}
                            className="rounded-md bg-uf-blue px-3 text-sm text-white disabled:opacity-50"
                        >
                            Send
                        </button>
                    </form>
                </div>
            )}

            <div className="flex justify-end">
                <button
                    onClick={() => setOpen((value) => !value)}
                    aria-label={`Chat${missed.length ? `, ${missed.length} missed` : ""}${pinged ? ", you were mentioned" : ""}`}
                    className="relative flex items-center gap-2 rounded-lg bg-uf-blue px-5 py-3 font-semibold text-white shadow-lg hover:opacity-90"
                >
                    {pinged && (
                        <span className="absolute -left-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-uf-orange text-xs font-bold text-white ring-2 ring-white">
                            !
                        </span>
                    )}

                    <span>Chat</span>
                    <span>{open ? "-" : "+"}</span>

                    {missed.length > 0 && (
                        <span className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1 text-xs font-bold text-uf-blue ring-2 ring-uf-blue">
                            {missed.length > 9 ? "9+" : missed.length}
                        </span>
                    )}
                </button>
            </div>
        </div>
    );
}
