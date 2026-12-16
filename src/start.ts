import { createStart, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import {
  adminTimingAction,
  createAdminTiming,
  isAdminApiPath,
  logAdminRequest,
  serverTimingFields,
  withServerTiming,
} from "./lib/admin/telemetry.server";
import { requestTimingContext } from "./lib/operations/requestTiming.server";

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

const adminTimingMiddleware = createMiddleware().server(async ({ next, request }) => {
  let pathname: string;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return next();
  }
  if (!isAdminApiPath(pathname)) return next();

  const timing = createAdminTiming();
  const started = performance.now();
  let status = 500;
  try {
    const result = await requestTimingContext.run(timing, () => next());
    const response = result instanceof Response ? result : result.response;
    if (!(response instanceof Response)) return result;
    status = response.status;
    const durationMs = performance.now() - started;
    const wrapped = withServerTiming(response, serverTimingFields(durationMs, timing.snapshot()));
    return result instanceof Response ? wrapped : { ...result, response: wrapped };
  } finally {
    logAdminRequest({
      action: adminTimingAction(pathname),
      method: request.method,
      status,
      durationMs: performance.now() - started,
      stages: timing.snapshot(),
    });
  }
});

export const startInstance = createStart(() => ({
  requestMiddleware: [errorMiddleware, adminTimingMiddleware],
}));
