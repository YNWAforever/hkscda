import { useEffect, useReducer } from "react";

/** setTimeout's delay is a signed 32-bit int; a longer wait is re-armed in steps. */
export const MAX_TIMER_DELAY_MS = 2_147_483_647;

type TimerDeps<Handle> = {
  now: () => number;
  setTimer: (callback: () => void, delayMs: number) => Handle;
  clearTimer: (handle: Handle) => void;
  onExpire: () => void;
};

/**
 * Calls `onExpire` once, at the expiry instant, if that instant is still ahead of `now()`.
 * Returns the cleanup that cancels the pending timer. An unparseable or already-reached expiry
 * schedules nothing: the caller already reads it as "not expired" or "expired" on render.
 */
export function scheduleExpiry<Handle>(
  expiresAtMs: number,
  { now, setTimer, clearTimer, onExpire }: TimerDeps<Handle>,
): () => void {
  if (!Number.isFinite(expiresAtMs)) return () => {};
  let handle: Handle | undefined;
  let cancelled = false;
  const arm = (fromTimer: boolean) => {
    if (cancelled) return;
    const remaining = expiresAtMs - now();
    if (remaining <= 0) {
      handle = undefined;
      if (fromTimer) onExpire();
      return;
    }
    handle = setTimer(() => arm(true), Math.min(remaining, MAX_TIMER_DELAY_MS));
  };
  arm(false);
  return () => {
    cancelled = true;
    if (handle !== undefined) clearTimer(handle);
  };
}

const defaultNow = () => Date.now();

/**
 * Whether `expiresAt` has passed, re-rendering the caller at the expiry instant so a control
 * gated on it (e.g. an Apply button) disables without waiting for an unrelated render.
 */
export function useExpiryReached(expiresAt: string, now: () => number = defaultNow): boolean {
  const expiresAtMs = Date.parse(expiresAt);
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  useEffect(
    () =>
      scheduleExpiry(expiresAtMs, {
        now,
        setTimer: (callback, delayMs) => setTimeout(callback, delayMs),
        clearTimer: (handle) => clearTimeout(handle),
        onExpire: rerender,
      }),
    [expiresAtMs, now],
  );
  return expiresAtMs <= now();
}
