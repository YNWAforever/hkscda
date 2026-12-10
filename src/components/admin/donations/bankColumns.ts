/**
 * The columns of the standard bank statement CSV, in file order. The panel explains each one;
 * `bankColumns.test.ts` keeps this list equal to `BANK_STATEMENT_HEADER`, the header the parser
 * requires.
 */
export const BANK_STATEMENT_COLUMNS = [
  "bank_reference",
  "received_on",
  "currency",
  "amount_hkd",
  "payment_hint",
] as const;

export type BankStatementColumn = (typeof BANK_STATEMENT_COLUMNS)[number];
