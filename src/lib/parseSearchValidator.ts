import type { ValidatorAdapter } from "@tanstack/react-router";

/**
 * Search stays optional on links; the parsed output keeps the defaults the page
 * consumes. This is the Zod-free counterpart of `searchValidator`.
 */
export function parseSearchValidator<TOutput extends Record<string, unknown>>(
  parse: (input: unknown) => TOutput,
): ValidatorAdapter<Partial<TOutput>, TOutput> {
  return {
    parse,
    types: { input: {}, output: {} } as {
      input: Partial<TOutput>;
      output: TOutput;
    },
  };
}
