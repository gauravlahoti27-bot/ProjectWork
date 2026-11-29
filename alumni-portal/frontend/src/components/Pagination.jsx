import { ChevronLeft, ChevronRight } from "lucide-react";

function pageList(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const set = new Set([1, pages, page, page - 1, page + 1]);
  const sorted = [...set].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  const out = [];
  sorted.forEach((n, i) => { if (i && n - sorted[i - 1] > 1) out.push("gap" + n); out.push(n); });
  return out;
}

export default function Pagination({ page, pages, total, pageSize, onChange, noun = "result", nounPlural = `${noun}s` }) {
  if (!total) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav className="pagination" aria-label="Pagination">
      <p className="muted num">Showing {from} to {to} of {total} {total === 1 ? noun : nounPlural}</p>
      {pages > 1 && (
        <div className="pages">
          <button className="pg" disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Previous page"><ChevronLeft size={18} /></button>
          {pageList(page, pages).map((n) =>
            typeof n === "string" ? <span key={n} className="gap">…</span> : (
              <button key={n} className="pg num" aria-current={n === page ? "page" : undefined} onClick={() => onChange(n)}>{n}</button>
            ))}
          <button className="pg" disabled={page >= pages} onClick={() => onChange(page + 1)} aria-label="Next page"><ChevronRight size={18} /></button>
        </div>
      )}
    </nav>
  );
}
