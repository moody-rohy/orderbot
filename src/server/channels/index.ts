import type { Channel, Tenant } from "@/core/domain";
import type { OutboundMessage } from "@/core/engine/types";
import { env } from "../env";
import { getStore } from "../store";
import { sendTelegramMessages } from "./telegram";
import { sendWhatsappMessages, type WhatsappCredentials } from "./whatsapp";

/** Per-tenant WhatsApp number, falling back to the deployment-wide env number. */
export function whatsappCredentials(tenant: Tenant): WhatsappCredentials | null {
  const e = env();
  const phoneNumberId = tenant.whatsappPhoneNumberId ?? e.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = tenant.whatsappAccessToken ?? e.WHATSAPP_ACCESS_TOKEN;
  if (!phoneNumberId || !accessToken) return null;
  return { phoneNumberId, accessToken, graphVersion: e.WHATSAPP_GRAPH_VERSION ?? "v24.0" };
}

/** Pushes messages to a customer outside of a request/response cycle (e.g. status updates). */
export async function sendToCustomer(
  tenant: Tenant,
  channel: Channel,
  chatId: string,
  messages: OutboundMessage[],
): Promise<void> {
  switch (channel) {
    case "telegram": {
      if (!tenant.telegramBotToken) throw new Error("Telegram bot token not configured for this business");
      return sendTelegramMessages(tenant.telegramBotToken, chatId, messages);
    }
    case "whatsapp": {
      const creds = whatsappCredentials(tenant);
      if (!creds) throw new Error("WhatsApp is not configured for this business");
      return sendWhatsappMessages(creds, chatId, messages);
    }
    case "web": {
      const store = getStore();
      for (const m of messages) await store.pushWebOutbox(tenant.id, chatId, m);
      return;
    }
  }
}
