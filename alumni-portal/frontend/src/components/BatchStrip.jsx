/**
 * The signature element: one bar per graduation year, bar height = how many alumni graduated that year.
 * Interactive (directory filter) when onSelect is given, otherwise a read-only illustration (landing page).
 */
export default function BatchStrip({ years = [], selected, onSelect, compact = false }) {
  const max = Math.max(1, ...years.map((y) => y.count));
  const interactive = typeof onSelect === "function";
  const peakYear = years.find((y) => y.count === max)?.year; // read-only strip highlights the biggest batch

  return (
    <ol className={`batch-strip ${compact ? "compact" : ""}`} aria-label="Alumni by graduation year">
      {years.map((y, i) => {
        const active = selected === y.year;
        const label = `Class of ${y.year}, ${y.count} ${y.count === 1 ? "alumnus" : "alumni"}`;
        const Tag = interactive ? "button" : "div";
        const extra = interactive ? { type: "button", "aria-pressed": active, "aria-label": label, onClick: () => onSelect(active ? null : y.year) } : { title: label };
        return (
          <li key={y.year}>
            <Tag className={`batch-col ${active ? "is-active" : ""} ${!interactive && y.year === peakYear ? "is-peak" : ""}`} {...extra}>
              <span className="batch-count num">{y.count}</span>
              <span className="batch-bar" style={{ "--h": `${Math.max(8, (y.count / max) * 100)}%`, "--i": i }} />
              <span className="batch-year num">{compact ? `’${String(y.year).slice(2)}` : y.year}</span>
            </Tag>
          </li>
        );
      })}
    </ol>
  );
}
