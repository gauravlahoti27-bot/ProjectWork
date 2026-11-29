import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../hooks/useAuth";
import { useFormat } from "../../hooks/useFormat";
import { useQuery } from "../../hooks/useQuery";
import { api, qs } from "../../services/api";
import type { ForecastDetail, ForecastList, ForecastRow } from "../../types";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "../shared/Feedback";

interface DemandForecastingViewProps {
  onProcureItem?: (item: ForecastRow) => void;
  onExportReport?: () => void;
  onNotify?: (message: string) => void;
}

const HORIZONS = [7, 14, 30, 90];
const PAGE_SIZE = 8;
const BADGES = [
  ["bg-[#002147]", "text-[#708ab5]"], ["bg-[#90efef]", "text-[#006e6e]"], ["bg-[#4c0007]", "text-[#f05052]"],
  ["bg-[#e0e3e6]", "text-[#191c1e]"], ["bg-[#aec7f6]/30", "text-[#002147]"],
];

/** Actual (solid) vs forecast (dashed) with the approximate 95% band, drawn from the stored forecast. */
const DemandChart: React.FC<{ detail: ForecastDetail }> = ({ detail }) => {
  const hist = detail.history.slice(-60);
  const fc = detail.series;
  const max = Math.max(1, ...hist.map((h) => h.value), ...fc.map((p) => p.hi));
  const nice = (() => { const m = 10 ** Math.floor(Math.log10(max)); return Math.ceil(max / m) * m; })();
  const n = hist.length + fc.length;
  const x = (i: number) => 60 + (i / Math.max(1, n - 1)) * 720;
  const y = (v: number) => 190 - (v / nice) * 150;
  const histPath = hist.map((h, i) => `${i ? "L" : "M"} ${x(i).toFixed(1)} ${y(h.value).toFixed(1)}`).join(" ");
  const fcPts = fc.map((p, i) => ({ x: x(hist.length + i), p }));
  const fcPath = fcPts.map((q, i) => `${i ? "L" : "M"} ${q.x.toFixed(1)} ${y(q.p.yhat).toFixed(1)}`).join(" ");
  const band = fcPts.length
    ? `M ${fcPts[0].x} ${y(fcPts[0].p.hi)} ` + fcPts.map((q) => `L ${q.x} ${y(q.p.hi)}`).join(" ") + " " + [...fcPts].reverse().map((q) => `L ${q.x} ${y(q.p.lo)}`).join(" ") + " Z"
    : "";
  if (n === 0) return <EmptyBlock icon="query_stats" title="No data to chart yet" />;
  const marker = x(hist.length - 0.5);
  const label = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  const ticks = [0, 0.33, 0.66, 1].map((t) => Math.round(t * (n - 1)));
  const dateAt = (i: number) => (i < hist.length ? hist[i]?.date : fc[i - hist.length]?.date);
  return (
    <svg className="w-full h-full" viewBox="0 0 800 240" preserveAspectRatio="none" role="img" aria-label={`Actual versus forecast daily demand for ${detail.product.name}`}>
      {[0, 1, 2, 3].map((k) => <line key={k} x1="60" y1={40 + k * 50} x2="780" y2={40 + k * 50} stroke={k === 3 ? "#c4c6cf" : "#eceef1"} strokeWidth={k === 3 ? 1.5 : 1} strokeDasharray={k === 3 ? undefined : "3 3"} />)}
      {[0, 1, 2, 3].map((k) => <text key={k} x="50" y={45 + k * 50} textAnchor="end" fill="#74777f" fontSize="11" fontFamily="sans-serif">{Math.round(nice * (1 - k / 3)).toLocaleString()}</text>)}
      {band && <path d={band} fill="#90efef" fillOpacity="0.35" />}
      {fcPath && <path d={fcPath} fill="none" stroke="#006e6e" strokeWidth="3" strokeDasharray="6 4" />}
      {histPath && <path d={histPath} fill="none" stroke="#000a1e" strokeWidth="2.5" />}
      <line x1={marker} y1="30" x2={marker} y2="190" stroke="#ba1a1a" strokeWidth="1.5" strokeDasharray="4 4" />
      <text x={marker + 5} y="42" fill="#ba1a1a" fontSize="10" fontWeight="bold">Today (forecast starts)</text>
      {ticks.map((i) => dateAt(i) && <text key={i} x={x(i)} y="212" textAnchor="middle" fill="#74777f" fontSize="11">{label(dateAt(i)!)}</text>)}
      <text x="60" y="232" fill="#74777f" fontSize="10">units per day ({detail.product.unit})</text>
    </svg>
  );
};

export const DemandForecastingView: React.FC<DemandForecastingViewProps> = ({ onProcureItem, onExportReport, onNotify }) => {
  const { facilityId, can } = useAuth();
  const f = useFormat();
  const [horizon, setHorizon] = useState(30);
  const [selectedCategory, setSelectedCategory] = useState("All Categories");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  const list = useQuery(() => api.get<ForecastList>(`/forecasts${qs({ facilityId, horizonDays: horizon })}`), [facilityId, horizon]);
  const rows = list.data?.rows ?? [];
  const summary = list.data?.summary;

  const categories = useMemo(() => ["All Categories", ...Array.from(new Set(rows.map((r) => r.category))).sort()], [rows]);
  const filteredItems = rows.filter((r) =>
    (selectedCategory === "All Categories" || r.category === selectedCategory) &&
    (r.name.toLowerCase().includes(searchQuery.toLowerCase()) || r.category.toLowerCase().includes(searchQuery.toLowerCase()) || r.sku.toLowerCase().includes(searchQuery.toLowerCase())));
  const pages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const pageItems = filteredItems.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  useEffect(() => { setPage(1); }, [selectedCategory, searchQuery, facilityId, horizon]);

  const selectedRow = rows.find((r) => r.forecastId && r.forecastId === selectedId) ?? rows.find((r) => r.forecastId && r.sufficientData) ?? null;
  const detail = useQuery(() => api.get<ForecastDetail>(`/forecasts/${selectedRow!.forecastId}`), [selectedRow?.forecastId], Boolean(selectedRow?.forecastId && selectedRow.sufficientData));

  const generate = async () => {
    setGenerating(true);
    try {
      await api.post("/forecasts/generate", { facilityId: facilityId || null, horizonDays: horizon });
      list.reload();
      onNotify?.(`Forecasts regenerated for the next ${horizon} days.`);
    } catch (e) {
      onNotify?.(`Could not generate forecasts: ${e instanceof Error ? e.message : "error"}`);
    } finally { setGenerating(false); }
  };

  const notForecastable = rows.filter((r) => r.sufficientData === false).length;

  return (
    <div id="demand-forecasting-view" className="space-y-6">
      {/* View Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#c4c6cf] pb-4">
        <div>
          <h1 className="font-serif-title font-bold text-[28px] text-[#000a1e] tracking-tight">AI Demand Forecasting</h1>
          <p className="text-[14px] text-[#44474e] mt-0.5">Predictive consumption modeling and multi-facility resource optimization.</p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <select
              id="demand-time-range-select"
              aria-label="Forecast horizon"
              value={horizon}
              onChange={(e) => setHorizon(Number(e.target.value))}
              className="appearance-none bg-white border border-[#74777f] rounded-lg px-3.5 py-2 pr-9 text-xs font-semibold text-[#191c1e] shadow-xs cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#000a1e]/20"
            >
              {HORIZONS.map((h) => <option key={h} value={h}>Next {h} Days</option>)}
            </select>
            <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-[18px] text-[#74777f] pointer-events-none">calendar_today</span>
          </div>

          {can("analytics:run") && (
            <button
              id="demand-generate-btn"
              onClick={generate}
              disabled={generating}
              className="flex items-center gap-1.5 bg-white hover:bg-[#f2f4f7] disabled:opacity-60 text-[#000a1e] border border-[#74777f] px-3.5 py-2 rounded-lg text-xs font-bold transition-all shadow-xs"
            >
              <span className={`material-symbols-outlined text-[16px] ${generating ? "animate-spin" : ""}`}>{generating ? "sync" : "model_training"}</span>
              <span>{generating ? "Generating…" : rows.some((r) => r.forecastId) ? "Regenerate" : "Generate Forecasts"}</span>
            </button>
          )}

          <button
            id="demand-export-report-btn"
            onClick={onExportReport}
            className="flex items-center gap-1.5 bg-[#000a1e] hover:bg-[#002147] text-white px-4 py-2 rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95"
          >
            <span className="material-symbols-outlined text-[16px]">download</span>
            <span>Export Report</span>
          </button>
        </div>
      </div>

      {list.loading && !list.data ? <LoadingBlock label="Loading forecasts…" /> : list.error ? <ErrorBlock message={list.error} onRetry={list.reload} /> : (
        <>
          {/* 4 Metric KPI Cards (all computed from stored forecasts) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-xl border border-[#c4c6cf] shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-[12px] font-medium text-[#74777f]">Forecast Accuracy</span>
                <div className="text-[26px] font-bold text-[#000a1e] mt-1 tracking-tight font-serif-title">{summary?.avgBacktestAccuracy != null ? `${summary.avgBacktestAccuracy}%` : "—"}</div>
                <div className="text-[11px] text-[#006e6e] font-semibold flex items-center gap-0.5 mt-0.5">
                  <span className="material-symbols-outlined text-[14px]">fact_check</span>
                  <span>Average back-test on last 14 days</span>
                </div>
              </div>
              <div className="w-full bg-[#eceef1] h-1.5 rounded-full overflow-hidden mt-4">
                <div className="bg-[#006e6e] h-full rounded-full" style={{ width: `${summary?.avgBacktestAccuracy ?? 0}%` }}></div>
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-[#c4c6cf] shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-[12px] font-medium text-[#74777f]">Projected Demand Value</span>
                <div className="text-[26px] font-bold text-[#000a1e] mt-1 tracking-tight font-serif-title">{summary ? f.moneyCompact(summary.projectedDemandValue) : "—"}</div>
                <div className="text-[11px] text-[#44474e] mt-0.5 font-medium">Forecast units × unit cost, next {horizon} days</div>
              </div>
              <div className="w-full bg-[#eceef1] h-1.5 rounded-full overflow-hidden mt-4">
                <div className="bg-[#002147] h-full rounded-full" style={{ width: `${summary?.products ? (summary.forecastable / summary.products) * 100 : 0}%` }}></div>
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-[#c4c6cf] shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-[12px] font-medium text-[#74777f]">Predicted Peak</span>
                <div className="text-[26px] font-bold text-[#000a1e] mt-1 tracking-tight font-serif-title">{summary?.peakDay ? f.date(summary.peakDay.date) : "—"}</div>
                <div className="text-[11px] text-[#ba1a1a] font-semibold flex items-center gap-0.5 mt-0.5">
                  <span className="material-symbols-outlined text-[14px]">warning</span>
                  <span>Highest forecast demand value</span>
                </div>
              </div>
              <div className="text-[11px] text-[#74777f] mt-3 font-mono">{summary?.peakDay ? `${f.moneyCompact(summary.peakDay.value)} across all products` : "Generate forecasts to see this"}</div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-[#c4c6cf] shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-[12px] font-medium text-[#74777f]">Forecast Coverage</span>
                <div className="text-[26px] font-bold text-[#000a1e] mt-1 tracking-tight font-serif-title">{summary ? `${summary.forecastable} / ${summary.products}` : "—"}</div>
                <div className="text-[11px] text-[#44474e] mt-0.5 font-medium">Products with enough history</div>
              </div>
              <div className="flex items-center gap-1 mt-3">
                <span className="w-2 h-2 rounded-full bg-[#006e6e]"></span>
                <span className="text-[10px] text-[#006e6e] font-bold">{summary?.rising ?? 0} with rising demand (≥ +10%)</span>
              </div>
            </div>
          </div>

          {/* Main Chart Section */}
          <div className="bg-white p-6 rounded-xl border border-[#c4c6cf] shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
              <div>
                <h2 className="font-serif-title font-bold text-[18px] text-[#000a1e]">
                  Actual vs. Forecasted Demand{selectedRow ? ` — ${selectedRow.name}` : ""}
                </h2>
                <p className="text-xs text-[#74777f] mt-0.5">
                  {selectedRow
                    ? `Daily consumption for the last 60 days against the ${horizon}-day forecast (${selectedRow.method}). Click a row below to change the product.`
                    : "Generate forecasts to see actual and predicted daily demand."}
                </p>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${selectedCategory === cat ? "bg-[#000a1e] text-white shadow-xs" : "bg-[#f2f4f7] text-[#44474e] hover:bg-[#e0e3e6]"}`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="h-64 w-full relative">
              {detail.loading ? <LoadingBlock label="Loading chart…" /> : detail.data ? <DemandChart detail={detail.data} /> : (
                <EmptyBlock icon="query_stats" title={selectedRow ? "No chart for this product" : "No forecast yet"} hint="Forecasts need at least 42 days of recorded consumption for a product." />
              )}
            </div>

            <div className="flex items-center justify-center gap-6 mt-4 pt-3 border-t border-[#eceef1] text-xs">
              <div className="flex items-center gap-2"><span className="w-4 h-1 bg-[#000a1e] rounded"></span><span className="font-medium text-[#191c1e]">Actual Demand</span></div>
              <div className="flex items-center gap-2"><span className="w-4 h-1 bg-[#006e6e] rounded border-b border-dashed border-[#006e6e]"></span><span className="font-medium text-[#191c1e]">AI Forecast (approx. 95% interval)</span></div>
            </div>
          </div>

          {/* Breakdown Table */}
          <div className="bg-white rounded-xl border border-[#c4c6cf] shadow-xs overflow-hidden">
            <div className="p-4 border-b border-[#c4c6cf] bg-[#f7f9fc] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-serif-title font-bold text-[17px] text-[#000a1e]">Forecast Breakdown (Next {horizon} Days)</h2>
                {notForecastable > 0 && <p className="text-[11px] text-[#74777f] mt-0.5">{notForecastable} product(s) do not have enough consumption history to forecast.</p>}
              </div>
              <div className="relative">
                <input
                  type="text"
                  placeholder="Search by SKU or Category..."
                  aria-label="Search forecasts"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-8 pr-3 py-1.5 text-xs bg-white border border-[#c4c6cf] rounded-lg focus:outline-none focus:ring-1 focus:ring-[#000a1e] w-64"
                />
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[16px] text-[#74777f]">search</span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#f2f4f7] border-b border-[#c4c6cf] text-[#44474e] font-semibold uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Medicine / SKU</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Historical ({horizon}d)</th>
                    <th className="py-3 px-4">AI Forecast</th>
                    <th className="py-3 px-4">Variance</th>
                    <th className="py-3 px-4" title="1 minus the error rate on the last 14 days held out from fitting. A back-test score, not a probability.">Back-test accuracy</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eceef1]">
                  {pageItems.length === 0 && (
                    <tr><td colSpan={7}><EmptyBlock icon="search_off" title={rows.length ? "No products match your filters" : "No products found"} /></td></tr>
                  )}
                  {pageItems.map((item, idx) => {
                    const [bg, fg] = BADGES[(page * PAGE_SIZE + idx) % BADGES.length];
                    const selected = selectedRow?.productId === item.productId;
                    return (
                      <tr key={item.productId} onClick={() => item.forecastId && item.sufficientData && setSelectedId(item.forecastId)}
                        className={`transition-colors ${item.sufficientData ? "cursor-pointer" : ""} ${selected ? "bg-[#aec7f6]/20" : "hover:bg-[#f7f9fc]"}`}>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-mono font-bold text-xs ${bg} ${fg}`}>{item.name.slice(0, 2).toUpperCase()}</div>
                            <div>
                              <span className="font-semibold text-[#191c1e] text-[13px]">{item.name}</span>
                              <div className="text-[10px] font-mono text-[#74777f]">{item.sku}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-[#44474e]">{item.category}</td>
                        {item.sufficientData ? (
                          <>
                            <td className="py-3.5 px-4 font-mono text-[#191c1e]">{f.num(item.historicalTotal)} {item.unit}</td>
                            <td className="py-3.5 px-4 font-mono font-bold text-[#000a1e]">{f.num(item.forecastTotal)} {item.unit}</td>
                            <td className="py-3.5 px-4">
                              <span className={`font-semibold font-mono ${(item.variancePct ?? 0) >= 0 ? "text-[#006e6e]" : "text-[#ba1a1a]"}`}>{f.pct(item.variancePct)}</span>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-2">
                                <div className="w-16 bg-[#eceef1] h-2 rounded-full overflow-hidden">
                                  <div className="bg-[#006e6e] h-full rounded-full" style={{ width: `${Math.round((item.backtestAccuracy ?? 0) * 100)}%` }}></div>
                                </div>
                                <span className="font-mono text-[11px] text-[#44474e]">{Math.round((item.backtestAccuracy ?? 0) * 100)}%</span>
                              </div>
                            </td>
                          </>
                        ) : (
                          <td colSpan={4} className="py-3.5 px-4 text-[11px] text-[#74777f]">{item.note ?? "No forecast generated yet"}</td>
                        )}
                        <td className="py-3.5 px-4 text-right">
                          {item.canProcure && can("procurement:create") ? (
                            <button onClick={(e) => { e.stopPropagation(); onProcureItem?.(item); }} className="bg-[#000a1e] hover:bg-[#002147] text-white px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-xs">
                              Procure Now
                            </button>
                          ) : item.canProcure ? (
                            <span className="text-[11px] text-[#ba1a1a] font-medium">Shortfall {f.num(item.shortfall)}</span>
                          ) : (
                            <span className="text-[11px] text-[#74777f] font-medium">{item.sufficientData ? "Stock covers forecast" : "—"}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="p-3 bg-[#f7f9fc] border-t border-[#c4c6cf] flex items-center justify-between text-xs text-[#74777f]">
              <span>
                {filteredItems.length === 0 ? "Showing 0 items" : `Showing ${(page - 1) * PAGE_SIZE + 1}-${Math.min(page * PAGE_SIZE, filteredItems.length)} of ${filteredItems.length} items`}
              </span>
              <div className="flex items-center gap-1">
                <button onClick={() => setPage(Math.max(1, page - 1))} disabled={page === 1} className="px-2.5 py-1 rounded border border-[#c4c6cf] hover:bg-white disabled:opacity-50">Previous</button>
                <span className="px-2.5 py-1 font-bold text-[#000a1e] bg-white border border-[#c4c6cf] rounded">{page}</span>
                <button onClick={() => setPage(Math.min(pages, page + 1))} disabled={page >= pages} className="px-2.5 py-1 rounded border border-[#c4c6cf] hover:bg-white disabled:opacity-50">Next</button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
