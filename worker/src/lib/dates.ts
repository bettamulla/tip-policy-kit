/**
 * Adds whole calendar years in UTC, clamping 29 February to 28 February when
 * the target year is not a leap year. Used for the three-year policy review.
 */
export function addYearsUtc(iso: string, years: number): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) {
    throw new Error(`Invalid date: ${iso}`);
  }
  const year = date.getUTCFullYear() + years;
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const candidate = new Date(Date.UTC(year, month, day, date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds()));
  if (candidate.getUTCMonth() !== month) {
    // 29 Feb rolled into March: clamp to the last day of the intended month.
    return new Date(Date.UTC(year, month + 1, 0, date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds())).toISOString();
  }
  return candidate.toISOString();
}
