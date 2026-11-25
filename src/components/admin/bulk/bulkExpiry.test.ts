import { describe, expect, test } from "bun:test";

import { MAX_TIMER_DELAY_MS, scheduleExpiry } from "./bulkExpiry";

function fakeTimers(start: number) {
  let clock = start;
  let nextId = 1;
  const timers = new Map<number, { at: number; callback: () => void }>();
  return {
    now: () => clock,
    setTimer: (callback: () => void, delayMs: number) => {
      const id = nextId++;
      timers.set(id, { at: clock + delayMs, callback });
      return id;
    },
    clearTimer: (id: number) => {
      timers.delete(id);
    },
    pending: () => [...timers.values()],
    advanceTo(time: number) {
      clock = time;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= clock) {
          timers.delete(id);
          timer.callback();
        }
      }
    },
  };
}

describe("scheduleExpiry", () => {
  test("fires once at the expiry instant, not before", () => {
    const timers = fakeTimers(1_000);
    let fired = 0;
    scheduleExpiry(6_000, { ...timers, onExpire: () => fired++ });

    expect(timers.pending()).toHaveLength(1);
    expect(timers.pending()[0]?.at).toBe(6_000);
    timers.advanceTo(5_999);
    expect(fired).toBe(0);
    timers.advanceTo(6_000);
    expect(fired).toBe(1);
    expect(timers.pending()).toHaveLength(0);
  });

  test("cleanup cancels the pending timer (unmount)", () => {
    const timers = fakeTimers(0);
    let fired = 0;
    const cleanup = scheduleExpiry(10_000, { ...timers, onExpire: () => fired++ });
    cleanup();
    expect(timers.pending()).toHaveLength(0);
    timers.advanceTo(20_000);
    expect(fired).toBe(0);
  });

  test("an expiry beyond the setTimeout limit re-arms instead of overflowing", () => {
    const timers = fakeTimers(0);
    let fired = 0;
    const expiresAt = MAX_TIMER_DELAY_MS + 5;
    scheduleExpiry(expiresAt, { ...timers, onExpire: () => fired++ });

    expect(timers.pending()[0]?.at).toBe(MAX_TIMER_DELAY_MS);
    timers.advanceTo(MAX_TIMER_DELAY_MS);
    expect(fired).toBe(0);
    expect(timers.pending()[0]?.at).toBe(expiresAt);
    timers.advanceTo(expiresAt);
    expect(fired).toBe(1);
  });

  test("an already-expired or unparseable expiry schedules nothing", () => {
    const timers = fakeTimers(10_000);
    let fired = 0;
    scheduleExpiry(5_000, { ...timers, onExpire: () => fired++ });
    scheduleExpiry(Number.NaN, { ...timers, onExpire: () => fired++ });
    expect(timers.pending()).toHaveLength(0);
    expect(fired).toBe(0);
  });
});
