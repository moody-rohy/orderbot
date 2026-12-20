/**
 * Sends server errors to Sentry when SENTRY_DSN is set, with plain fetch (no SDK).
 * Only the error, its stack, the path without query string, the method and the route go out:
 * no headers, cookies, bodies or customer data.
 */

export interface ErrorInfo {
  path?: string;
  method?: string;
  route?: string;
  routeType?: string;
  /** Shop slug, when the error belongs to one shop. */
  shop?: string;
  message?: string;
}

interface Dsn {
  key: string;
  envelopeUrl: string;
  dsn: string;
}

/** https://<key>@o1.ingest.sentry.io/<project> → the envelope endpoint, or null if malformed. */
export function parseDsn(dsn: string | undefined): Dsn | null {
  if (!dsn) return null;
  try {
    const url = new URL(dsn);
    const project = url.pathname.replace(/^\/+|\/+$/g, "");
    if (url.protocol !== "https:" || !url.username || !/^\d+$/.test(project)) return null;
    return { key: url.username, envelopeUrl: `https://${url.host}/api/${project}/envelope/`, dsn };
  } catch {
    return null;
  }
}

interface Frame {
  function?: string;
  filename: string;
  lineno?: number;
  colno?: number;
}

/** V8 "at fn (file:1:2)" lines → Sentry frames, oldest call first. */
export function stackFrames(stack: string | undefined): Frame[] {
  if (!stack) return [];
  const frames: Frame[] = [];
  for (const line of stack.split("\n").slice(1, 51)) {
    const m = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/.exec(line);
    if (m) frames.push({ function: m[1] || "<anonymous>", filename: m[2], lineno: Number(m[3]), colno: Number(m[4]) });
  }
  return frames.reverse();
}

/** The envelope body Sentry's ingest endpoint takes: header line, item header line, event line. */
export function sentryEnvelope(err: unknown, info: ErrorInfo, dsn: Dsn, now: Date, eventId: string, environment: string): string {
  const e = err instanceof Error ? err : new Error(String(err));
  const digest = typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : undefined;
  const event = {
    event_id: eventId,
    timestamp: now.getTime() / 1000,
    platform: "node",
    level: "error",
    environment,
    ...(info.route ? { transaction: info.route } : {}),
    exception: { values: [{ type: e.name, value: e.message.slice(0, 1000), stacktrace: { frames: stackFrames(e.stack) } }] },
    ...(info.path ? { request: { url: info.path.split("?")[0], method: info.method } } : {}),
    tags: {
      ...(info.routeType ? { route_type: info.routeType } : {}),
      ...(info.shop ? { shop: info.shop } : {}),
      ...(digest ? { digest } : {}),
    },
    ...(info.message ? { extra: { context: info.message } } : {}),
  };
  return [
    JSON.stringify({ event_id: eventId, dsn: dsn.dsn, sent_at: now.toISOString() }),
    JSON.stringify({ type: "event" }),
    JSON.stringify(event),
  ].join("\n");
}

/** Never throws and gives up after 3 s: reporting must not break or slow the request. */
export async function reportError(err: unknown, info: ErrorInfo = {}): Promise<void> {
  const dsn = parseDsn(process.env.SENTRY_DSN);
  if (!dsn) return;
  try {
    const eventId = crypto.randomUUID().replace(/-/g, "");
    const environment = process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development";
    await fetch(dsn.envelopeUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${dsn.key}, sentry_client=orderbot/1.0`,
      },
      body: sentryEnvelope(err, info, dsn, new Date(), eventId, environment),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Sentry down or unreachable: the error is still in the Vercel logs.
  }
}
