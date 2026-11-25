/**
 * LIKE/ILIKE operands for PostgREST filters, so a search term matches only itself.
 *
 * Two layers read the operand, and each consumes its own escapes:
 *
 *  1. PostgREST parses a double-quoted `.or()` value and drops the backslash before ANY
 *     character (`"a\%b"` reaches Postgres as `a%b`), so quoting must happen last.
 *  2. Postgres LIKE treats `%` and `_` as wildcards and `\` as its escape character.
 *
 * The old per-repository helpers escaped both layers in one pass, so PostgREST stripped the
 * LIKE escapes: `50%` matched anything starting with "50", `a_b` matched "axb", and a literal
 * backslash escaped the next character instead of matching itself.
 */

/** Escapes LIKE wildcards and the LIKE escape character. */
export function escapeLikePattern(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

/**
 * A quoted "contains" operand for `.or("col.ilike.<operand>,…")`. Quoting keeps `,` `.` `:`
 * `(` `)` in the term literal to the `.or()` grammar; the LIKE escapes are doubled so they
 * survive PostgREST's quoted-value parsing.
 */
export function quotedContainsOperand(value: string): string {
  const pattern = `%${escapeLikePattern(value)}%`;
  return `"${pattern.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}
