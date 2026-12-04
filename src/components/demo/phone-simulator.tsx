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
  imageUrl?: string;
  at: string;
}

/** What the page posts: engine input, except a photo travels as base64 (the server makes the ref). */
type SimInput = Exclude<Inbound, { kind: "photo" }> | { kind: "photo"; data: string };
const PHOTO_MAX_BYTES = 2 * 1024 * 1024;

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
    async (input: SimInput, echo: string, id = chatId, echoImage?: string) => {
      if (!id) return;
      append([{ from: "customer", text: echo, imageUrl: echoImage }]);
      setBusy(true);
      try {
        const res = await fetch("/api/simulator", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tenant: tenantSlug, chatId: id, input }),
        });
        const data = (await res.json()) as { replies?: OutboundMessage[] };
        append((data.replies ?? []).map((r) => ({ from: "bot", text: r.text, buttons: r.buttons, imageUrl: r.imageUrl })));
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
          append(data.messages.map((m) => ({ from: "bot", text: m.text, buttons: m.buttons, imageUrl: m.imageUrl })));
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

  const sendPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || busy) return;
    if (file.size > PHOTO_MAX_BYTES) {
      append([{ from: "bot", text: "⚠️ That photo is over 2 MB. Please send a smaller screenshot." }]);
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    void send({ kind: "photo", data: btoa(binary) }, "📷 Photo", chatId, URL.createObjectURL(file));
  };

  return (
    <div
      className="relative mx-auto flex h-[680px] w-full max-w-[370px] flex-col overflow-hidden rounded-[2.75rem] border-[11px] border-ink bg-ink shadow-[0_40px_80px_-30px_rgba(10,79,53,0.6)]"
      data-testid="phone"
    >
      <div className="flex items-center gap-3 bg-pandan px-4 pt-6 pb-3 text-white">
        <div className="grid size-9 place-items-center rounded-full bg-kunyit text-lg" aria-hidden>
          🫖
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{businessName}</div>
          <div className="text-xs text-white/70">{busy ? "typing…" : "online"}</div>
        </div>
        <button
          onClick={reset}
          className="rounded-full p-2 text-white/80 hover:bg-white/10"
          title="Start a new chat"
          aria-label="Start a new chat"
        >
          <RotateCcw className="size-4" />
        </button>
      </div>

      <div ref={scroller} className="flex-1 space-y-2 overflow-y-auto bg-formica bg-[radial-gradient(#d6e2da_1px,transparent_1px)] [background-size:14px_14px] px-3 py-4" data-testid="chat-log">
        {entries.map((entry) => (
          <div key={entry.id} className={cn("flex flex-col", entry.from === "customer" ? "items-end" : "items-start")}>
            <div
              className={cn(
                "max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 text-[13.5px] leading-snug shadow-sm",
                entry.from === "customer" ? "rounded-tr-none bg-kunyit-soft" : "rounded-tl-none bg-white",
              )}
              data-testid={entry.from === "bot" ? "bot-message" : "customer-message"}
            >
              {entry.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- shop-uploaded or local preview images
                <img src={entry.imageUrl} alt="" className="mb-2 max-h-64 w-full rounded-md object-contain" data-testid="chat-image" />
              )}
              <RichText text={entry.text} />
              <div className="mt-1 text-right text-[10px] text-ink/40">{entry.at}</div>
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
                        className="flex-1 truncate rounded-lg border border-pandan/25 bg-white px-2 py-1.5 text-[12.5px] font-semibold text-pandan-deep shadow-[0_1px_0_rgba(14,107,71,0.25)] transition hover:border-pandan hover:bg-accent active:translate-y-px disabled:opacity-60"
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

      <form onSubmit={submit} className="flex items-center gap-2 bg-white px-2 py-2 pb-4">
        <label
          className={cn(
            "grid size-10 shrink-0 cursor-pointer place-items-center rounded-full text-lg text-ink/60 hover:bg-formica",
            busy && "pointer-events-none opacity-40",
          )}
          title="Attach a photo"
        >
          📎
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Attach a photo" onChange={sendPhoto} />
        </label>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Type a message"
          className="h-10 flex-1 rounded-full bg-formica px-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-pandan"
          aria-label="Message"
        />
        <button
          type="submit"
          disabled={busy || !draft.trim()}
          className="grid size-10 place-items-center rounded-full bg-pandan text-white disabled:opacity-40"
          aria-label="Send"
        >
          <SendHorizontal className="size-4" />
        </button>
      </form>
    </div>
  );
}
