import { alertAdmin } from "./alerts";
import { planAllowsSheets } from "@/core/plans";
import { createSign } from "node:crypto";
import type { Order, Tenant } from "@/core/domain";
import { CSV_HEADERS, neutraliseFormula, orderToRow } from "@/core/csv";
import { env, isSheetsEnabled } from "./env";

/*
 * Optional Google Sheets sync: appends each new order as a row.
 * Enabled with GOOGLE_SHEETS_ENABLED=true + a service account. Uses the REST API
 * directly (signed JWT -> access token) to avoid pulling in the large googleapis SDK.
 */

let cachedToken: { token: string; expiresAt: number } | null = null;

function base64url(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token;
  const e = env();
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(
    JSON.stringify({
      iss: e.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      scope: "https://www.googleapis.com/auth/spreadsheets",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  // Env vars usually store the PEM with literal "\n" sequences.
  const privateKey = e.GOOGLE_PRIVATE_KEY!.replace(/\\n/g, "\n");
  const signature = createSign("RSA-SHA256").update(`${header}.${claims}`).sign(privateKey, "base64url");

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${claims}.${signature}`,
    }),
  });
  if (!res.ok) throw new Error(`Google token error ${res.status}: ${await res.text()}`);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { token: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 };
  return json.access_token;
}

export function sheetIdFor(tenant: Tenant): string | undefined {
  return tenant.settings.googleSheetId || env().GOOGLE_SHEETS_SPREADSHEET_ID;
}

/** Appends one order. Never throws — a Sheets outage must not break ordering. */
export async function appendOrderToSheet(tenant: Tenant, order: Order): Promise<void> {
  const spreadsheetId = sheetIdFor(tenant);
  if (!isSheetsEnabled() || !spreadsheetId || !planAllowsSheets(tenant.plan)) return;
  try {
    const token = await accessToken();
    const range = encodeURIComponent("A1");
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      // USER_ENTERED would run "=…" typed by a customer (name, address, note) as a formula.
      body: JSON.stringify({ values: [orderToRow(order).map(neutraliseFormula)] }),
    });
    if (!res.ok) throw new Error(`Sheets append ${res.status}: ${await res.text()}`);
  } catch (err) {
    console.warn("[sheets] append failed", err);
    await alertAdmin("sheets_failed", { tenant, error: err, message: `Order #${order.orderNumber}` });
  }
}

export const SHEET_HEADER_ROW = CSV_HEADERS;
