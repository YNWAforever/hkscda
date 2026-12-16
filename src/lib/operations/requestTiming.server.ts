import { AsyncLocalStorage } from "node:async_hooks";
export type RequestTimingStage = "auth" | "role" | "cache" | "rpc" | "serialize";
export type RequestTiming = {
  measure<T>(stage: RequestTimingStage, operation: () => Promise<T>): Promise<T>;
  observe(stage: RequestTimingStage, durationMs: number): void;
  snapshot(): Partial<Record<RequestTimingStage, number>>;
  action?: string;
};
export const requestTimingContext = new AsyncLocalStorage<RequestTiming>();
export async function measureRequestStage<T>(
  stage: RequestTimingStage,
  operation: () => Promise<T>,
): Promise<T> {
  const timing = requestTimingContext.getStore();
  return timing ? timing.measure(stage, operation) : operation();
}

/** A fresh timing context for a request middleware or a direct handler wrapper. */
export function createRequestTiming(now = () => performance.now()): RequestTiming {
  const stages: Partial<Record<RequestTimingStage, number>> = {};
  const observe = (stage: RequestTimingStage, durationMs: number) => {
    if (Number.isFinite(durationMs)) stages[stage] = (stages[stage] ?? 0) + Math.max(0, durationMs);
  };
  return {
    observe,
    snapshot: () => ({ ...stages }),
    measure: async <T>(stage: RequestTimingStage, operation: () => Promise<T>) => {
      const start = now();
      try {
        return await operation();
      } finally {
        observe(stage, now() - start);
      }
    },
  };
}
