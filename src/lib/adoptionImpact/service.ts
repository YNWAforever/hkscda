import { trailingMonths, type TrailingMonth } from "../adoptions/publicImpact";
import {
  adoptionImpactClearSchema,
  adoptionImpactSaveSchema,
  type AdoptionImpactClearInput,
  type AdoptionImpactSaveInput,
} from "./schemas";
import type {
  AdoptionImpactMonth,
  AdoptionImpactRow,
  AdoptionImpactValue,
  AdoptionImpactWindow,
} from "./types";

export class AdoptionImpactConflictError extends Error {
  name = "AdoptionImpactConflictError";
}

export class AdoptionImpactWindowError extends Error {
  name = "AdoptionImpactWindowError";
}

export type { AdoptionImpactRow } from "./types";

export interface AdoptionImpactRepository {
  list(monthKeys: string[]): Promise<AdoptionImpactRow[]>;
  systemCounts(months: TrailingMonth[]): Promise<Record<string, number>>;
  save(input: {
    actorUserId: string;
    month: string;
    count: number;
    expectedVersion: number;
  }): Promise<AdoptionImpactValue>;
  clear(input: {
    actorUserId: string;
    month: string;
    expectedVersion: number;
  }): Promise<AdoptionImpactValue>;
}

/**
 * The public report only prints the latest 12 Hong Kong months, so the editor writes
 * exactly those months. A stale tab that tries an older month is refused with a window
 * error rather than saving a figure nobody can see.
 */
export function createAdoptionImpactService({
  repo,
  now = () => new Date(),
}: {
  repo: AdoptionImpactRepository;
  now?: () => Date;
}) {
  function currentWindow() {
    return trailingMonths(now());
  }
  function assertInWindow(month: string) {
    if (!currentWindow().some((entry) => entry.month === month)) {
      throw new AdoptionImpactWindowError("Only the latest 12 months can be edited");
    }
  }

  return {
    async list(): Promise<AdoptionImpactWindow> {
      const months = currentWindow();
      const [rows, system] = await Promise.all([
        repo.list(months.map((entry) => entry.month)),
        repo.systemCounts(months),
      ]);
      const byMonth = new Map(rows.map((row) => [row.month, row]));
      return {
        months: months.map(({ month }): AdoptionImpactMonth => {
          const row = byMonth.get(month);
          return {
            month,
            systemCount: system[month] ?? 0,
            manual: row
              ? { count: row.count, version: row.version, updatedAt: row.updatedAt }
              : null,
          };
        }),
      };
    },

    async save({
      actorUserId,
      input,
    }: {
      actorUserId: string;
      input: unknown;
    }): Promise<AdoptionImpactValue> {
      const parsed: AdoptionImpactSaveInput = adoptionImpactSaveSchema.parse(input);
      assertInWindow(parsed.month);
      return repo.save({ actorUserId, ...parsed });
    },

    async clear({
      actorUserId,
      input,
    }: {
      actorUserId: string;
      input: unknown;
    }): Promise<AdoptionImpactValue> {
      const parsed: AdoptionImpactClearInput = adoptionImpactClearSchema.parse(input);
      assertInWindow(parsed.month);
      return repo.clear({ actorUserId, ...parsed });
    },
  };
}
