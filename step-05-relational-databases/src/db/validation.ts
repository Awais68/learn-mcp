/** Input rules shared by the sales tools. */
import { z } from "zod";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_MONTHS = 24;

/** True for a real calendar date in `YYYY-MM-DD` form. */
export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;

  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return false;

  // Reject 2025-02-30, which `Date` would silently roll into March.
  return date.toISOString().slice(0, 10) === value;
}

/** The number of calendar months an inclusive range touches. */
export function inclusiveMonthSpan(from: string, to: string): number {
  const [fromYear, fromMonth] = from.split("-").map(Number) as [number, number];
  const [toYear, toMonth] = to.split("-").map(Number) as [number, number];
  return (toYear - fromYear) * 12 + (toMonth - fromMonth) + 1;
}

export const isoDate = z
  .string()
  .trim()
  .refine(isValidIsoDate, {
    message: "Use a real date in YYYY-MM-DD form, for example 2025-01-31.",
  });

/**
 * An inclusive date range with a hard span.
 *
 * The span limit is a context limit, not a business rule: a two-year range
 * keeps a monthly answer small enough for a model to read. Callers who need
 * more should ask for a narrower period, or ask for a year at a time.
 */
export function checkDateRange(
  { from, to }: { from: string; to: string },
  ctx: z.RefinementCtx,
): void {
  if (from > to) {
    ctx.addIssue({
      code: "custom",
      path: ["to"],
      message: "`to` must be on or after `from`.",
    });
    return;
  }

  if (inclusiveMonthSpan(from, to) > MAX_RANGE_MONTHS) {
    ctx.addIssue({
      code: "custom",
      path: ["to"],
      message: `Ask for at most ${MAX_RANGE_MONTHS} months at a time.`,
    });
  }
}

export const rowLimit = (maximum: number, fallback: number) =>
  z
    .number()
    .int()
    .min(1)
    .max(maximum)
    .default(fallback)
    .describe(
      `How many rows to return, 1 to ${maximum}. Defaults to ${fallback}.`,
    );

