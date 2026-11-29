export const DAY = 86_400_000;
export const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
export const addDays = (d: Date, days: number) => new Date(d.getTime() + days * DAY);
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY);
export const isoWeekKey = (d: Date) => {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${Math.ceil(((t.getTime() - yearStart.getTime()) / DAY + 1) / 7)}`;
};

/** Calendar days from today (UTC) to a date. Expiry dates are date-only: a batch is usable up to, not including, its expiry date. */
export const daysUntil = (date: Date, from: Date = new Date()) => Math.round((startOfUtcDay(date).getTime() - startOfUtcDay(from).getTime()) / DAY);
