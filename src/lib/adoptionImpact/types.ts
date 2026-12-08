/** One month of the public adoption report, with its system and association figures. */
export type AdoptionImpactMonth = {
  /** `YYYY-MM`, Hong Kong calendar month. */
  month: string;
  /** Unreturned successful_adoption rows approved in that month. */
  systemCount: number;
  /** The association-provided figure, when staff entered one. */
  manual: { count: number; version: number; updatedAt: string } | null;
};

export type AdoptionImpactWindow = {
  months: AdoptionImpactMonth[];
};

/** A stored association figure as the editor loads it. */
export type AdoptionImpactRow = {
  month: string;
  count: number;
  version: number;
  updatedAt: string;
};

/** The value a write returns, from either the insert/update or the delete RPC. */
export type AdoptionImpactValue = {
  month: string;
  count: number;
  version: number;
};
