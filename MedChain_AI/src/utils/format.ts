export const makeFormatters = (currency: { code: string; locale: string }) => ({
  money: (v: number | null | undefined, digits = 0) =>
    v === null || v === undefined ? "—" : new Intl.NumberFormat(currency.locale, { style: "currency", currency: currency.code, maximumFractionDigits: digits }).format(v),
  /** Compact currency for big numbers, e.g. ₹14.4L / ₹1.2Cr in en-IN. */
  moneyCompact: (v: number | null | undefined) =>
    v === null || v === undefined ? "—" : new Intl.NumberFormat(currency.locale, { style: "currency", currency: currency.code, notation: "compact", maximumFractionDigits: 1 }).format(v),
  num: (v: number | null | undefined, digits = 0) =>
    v === null || v === undefined ? "—" : new Intl.NumberFormat(currency.locale, { maximumFractionDigits: digits }).format(v),
  pct: (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(digits)}%`),
  date: (v: string | Date | null | undefined) => (v ? new Date(v).toLocaleDateString(currency.locale, { day: "2-digit", month: "short", year: "numeric" }) : "—"),
});
export type Formatters = ReturnType<typeof makeFormatters>;

export const timeAgo = (iso: string | Date) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};
