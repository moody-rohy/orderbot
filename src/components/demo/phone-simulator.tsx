"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw, SendHorizontal } from "lucide-react";
import type { Button as BotButton, Inbound, OutboundMessage } from "@/core/engine/types";
import { cn } from "@/lib/utils";

interface ChatEntry {
  id: number;
  from: "customer" | "bot";
  text: string;
  buttons?: BotButton[][];
  at: string;
}

const CHAT_KEY = "orderbot-demo-chat-id";

function newChatId() {
  return `web-${crypto.randomUUID()}`;
}

/** Renders the engine's *bold* markup and line breaks. */
function RichText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*[^*\n]+\*)/g).map((part, i) =>
        part.startsWith("*") && part.endsWith("*") && part.length > 2 ? (
          <strong key={i}>{part.slice(1, -1)}</strong>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

const clock = () => new Date().toLocaleTimeString("en-MY", { hour: "numeric", minute: "2-digit" });

export function PhoneSimulator({ tenantSlug, businessName }: { tenantSlug: string; businessName: string }) {
  // The chat id is never rendered, so reading sessionStorage during the client render is hydration-safe.
  const [initial] = useState<{ chatId: string | null; fresh: boolean }>(() => {
    if (typeof window === "undefined") return { chatId: null, fresh: false };
    const existing = sessionStorage.getItem(CHAT_KEY);
    if (existing) return { chatId: existing, fresh: false };
    const id = newChatId();
    sessionStorage.setItem(CHAT_KEY, id);
    return { chatId: id, fresh: true };
  });
  const [chatId, setChatId] = useState(initial.chatId);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const nextId = useRef(1);
  const scroller = useRef<HTMLDivElement>(null);

  const append = useCallback((items: Omit<ChatEntry, "id" | "at">[]) => {
    setEntries((prev) => [...prev, ...items.map((e) => ({ ...e, id: nextId.current++, at: clock() }))]);
  }, []);

  const send = useCallback(
    async (input: Inbound, echo: string, id = chatId) => {
      if (!id) return;
      append([{ from: "customer", text: echo }]);
      setBusy(true);
      try {
        const res = await fetch("/api/simulator", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tenant: tenantSlug, chatId: id, input }),
        });
        const data = (await res.json()) as { replies?: OutboundMessage[] };
        append((data.replies ?? []).map((r) => ({ from: "bot", text: r.text, buttons: r.buttons })));
      } catch {
        append([{ from: "bot", text: "⚠️ Network error — please try again." }]);
      } finally {
        setBusy(false);
      }
    },
    [append, chatId, tenantSlug],
  );

  // A brand-new chat says "Hi" automatically so the bot greets the visitor.
  // An existing chat (page refresh) shows a menu prompt instead of replaying history.
  useEffect(() => {
    if (!initial.chatId) return;
    const opener = initial.fresh ? "Hi" : "Menu";
    // Deferred + cancellable so React StrictMode's double mount doesn't greet twice.
    const timer = setTimeout(() => void send({ kind: "text", text: opener }, opener, initial.chatId), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  // Poll for order-status notifications pushed by the owner dashboard.
  useEffect(() => {
    if (!chatId) return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/simulator/poll?chatId=${chatId}&tenant=${encodeURIComponent(tenantSlug)}`);
        const data = (await res.json()) as { messages?: OutboundMessage[] };
        if (data.messages?.length) {
          append(data.messages.map((m) => ({ from: "bot", text: m.text, buttons: m.buttons })));
        }
      } catch {
        /* offline — try again next tick */
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [append, chatId, tenantSlug]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [entries]);

  const reset = () => {
    const id = newChatId();
    sessionStorage.setItem(CHAT_KEY, id);
    setChatId(id);
    setEntries([]);
    void send({ kind: "text", text: "Hi" }, "Hi", id);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    void send({ kind: "text", text }, text);
  };

  return (
    <div
      className="relative mx-auto flex h-[720px] w-full max-w-[380px] flex-col overflow-hidden rounded-[2.5rem] border-[10px] border-neutral-900 bg-neutral-900 shadow-2xl"
      data-testid="phone"
    >
      <div className="flex items-center gap-3 bg-emerald-700 px-4 pt-6 pb-3 text-white">
        <div className="grid size-9 place-items-center rounded-full bg-white/20 text-lg" aria-hidden>
          🫖
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{businessName}</div>
          <div className="text-xs text-emerald-100">{busy ? "typing…" : "bot · online"}</div>
        </div>
        <button
          onClick={reset}
          className="rounded-full p-2 text-emerald-100 hover:bg-white/10"
          title="Start a new chat"
          aria-label="Start a new chat"
        >
          <RotateCcw className="size-4" />
        </button>
      </div>

      <div ref={scroller} className="flex-1 space-y-2 overflow-y-auto bg-[#efe7dd] px-3 py-4" data-testid="chat-log">
        {entries.map((entry) => (
          <div key={entry.id} className={cn("flex flex-col", entry.from === "customer" ? "items-end" : "items-start")}>
            <div
              className={cn(
                "max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 text-[13.5px] leading-snug shadow-sm",
                entry.from === "customer" ? "rounded-tr-none bg-[#d9fdd3]" : "rounded-tl-none bg-white",
              )}
              data-testid={entry.from === "bot" ? "bot-message" : "customer-message"}
            >
              <RichText text={entry.text} />
              <div className="mt-1 text-right text-[10px] text-neutral-400">{entry.at}</div>
            </div>
            {entry.buttons && (
              <div className="mt-1 flex w-[85%] flex-col gap-1">
                {entry.buttons.map((row, ri) => (
                  <div key={ri} className="flex gap-1">
                    {row.map((b) => (
                      <button
                        key={b.payload}
                        disabled={busy}
                        onClick={() => void send({ kind: "button", payload: b.payload }, b.label)}
                        className="flex-1 truncate rounded-md bg-white/90 px-2 py-1.5 text-[12.5px] font-medium text-emerald-800 shadow-sm transition hover:bg-white active:scale-[0.98] disabled:opacity-60"
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <form onSubmit={submit} className="flex items-center gap-2 bg-[#f0f0f0] px-2 py-2 pb-4">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Type a message"
          className="h-10 flex-1 rounded-full bg-white px-4 text-sm outline-none"
          aria-label="Message"
        />
        <button
          type="submit"
          disabled={busy || !draft.trim()}
          className="grid size-10 place-items-center rounded-full bg-emerald-700 text-white disabled:opacity-50"
          aria-label="Send"
        >
          <SendHorizontal className="size-4" />
        </button>
      </form>
    </div>
  );
}
