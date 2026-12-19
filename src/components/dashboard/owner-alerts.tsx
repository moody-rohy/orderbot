"use client";

import { useState, useTransition } from "react";
import { BellRing } from "lucide-react";
import { createOwnerLinkCodeAction, unlinkOwnerChatAction, type OwnerCodeResult } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { OwnerChat } from "@/server/store/types";
import { useDash } from "./dash-lang";
import { cn } from "@/lib/utils";

interface Props {
  chats: OwnerChat[];
  hasTelegramToken: boolean;
}

/** Settings card: one-time code for `/owner <code>`, and the list of linked owner chats. */
export function OwnerAlertsCard({ chats, hasTelegramToken }: Props) {
  const t = useDash();
  const [result, setResult] = useState<OwnerCodeResult | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <Card className="h-fit" data-testid="owner-alerts">
      <CardHeader>
        <CardTitle>{t.tr("Order alerts on Telegram")}</CardTitle>
        <CardDescription>
          {t.tr("Get each new order on your own phone, with buttons to mark it Preparing, Ready or Cancelled.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!hasTelegramToken ? (
          <p className="text-sm text-muted-foreground">{t.tr("Connect your Telegram bot first: paste its token in Connections.")}</p>
        ) : (
          <>
            <Button
              variant="sign"
              className="w-full"
              disabled={pending}
              onClick={() => startTransition(async () => setResult(await createOwnerLinkCodeAction()))}
            >
              <BellRing /> {pending ? t.tr("Making a code…") : result?.code ? t.tr("Get a new code") : t.tr("Get a link code")}
            </Button>
            {result?.code && (
              <div className="space-y-1.5 rounded-lg bg-kunyit-soft p-3 text-sm">
                <p>{t.tr("Within 10 minutes, open your shop's bot in Telegram on your phone and send:")}</p>
                <code data-testid="owner-link-command" className="block rounded bg-paper p-2 text-center text-lg font-bold tracking-wider">
                  /owner {result.code}
                </code>
                <p className="text-xs text-muted-foreground">{t.tr("Reload this page after linking to see it below.")}</p>
              </div>
            )}
            {result && !result.ok && <p className="text-sm text-destructive">{result.message}</p>}
          </>
        )}

        <div className="space-y-1.5">
          <p className="text-sm font-medium">{t.tr("Linked chats")}</p>
          {chats.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t.tr("None yet.")}</p>
          ) : (
            <ul className="space-y-1.5">
              {chats.map((chat) => (
                <LinkedChat key={chat.chatId} chat={chat} />
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function LinkedChat({ chat }: { chat: OwnerChat }) {
  const t = useDash();
  const [pending, startTransition] = useTransition();
  const [gone, setGone] = useState(false);
  return (
    <li className={cn("flex items-center justify-between gap-2 text-sm", gone && "opacity-50")}>
      <span>
        {chat.name || t.tr("Telegram chat")} <span className="text-xs text-muted-foreground">· since {chat.createdAt.slice(0, 10)}</span>
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={pending || gone}
        onClick={() =>
          startTransition(async () => {
            await unlinkOwnerChatAction(chat.chatId);
            setGone(true);
          })
        }
      >
        {gone ? t.tr("Unlinked") : t.tr("Unlink")}
      </Button>
    </li>
  );
}
