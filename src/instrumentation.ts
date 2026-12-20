import type { Instrumentation } from "next";

/** Server errors (pages, route handlers, server actions) go to Sentry when SENTRY_DSN is set. */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportError } = await import("./server/error-report");
  await reportError(err, { path: request.path, method: request.method, route: context.routePath, routeType: context.routeType });
};
