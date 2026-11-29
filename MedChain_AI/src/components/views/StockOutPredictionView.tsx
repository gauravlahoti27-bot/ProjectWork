import React, { useState } from "react";
import { useAuth } from "../../hooks/useAuth";
import { useFormat } from "../../hooks/useFormat";
import { useQuery } from "../../hooks/useQuery";
import { api, qs } from "../../services/api";
import type { StockOutList, StockOutRow } from "../../types";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "../shared/Feedback";

interface StockOutPredictionViewProps {
  onRestockItem?: (item: StockOutRow) => void;
  onNotify?: (message: string) => void;
  onCreateAlert?: () => void;
  onExportReport?: () => void;
}

export const StockOutPredictionView: React.FC<StockOutPredictionViewProps> = ({
  onRestockItem,
  onCreateAlert,
  onExportReport,
  onNotify,
}) => {
  const { user, facilityId, can } = useAuth();
  const f = useFormat();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFacility, setSelectedFacility] = useState(facilityId);
  const [analyzing, setAnalyzing] = useState(false);
  const [filterCritical, setFilterCritical] = useState(true);
  const [filterElevated, setFilterElevated] = useState(true);
  const [filterNormal, setFilterNormal] = useState(true);

  const levels = [filterCritical && "CRITICAL", filterElevated && "ELEVATED", filterNormal && "NORMAL"].filter(Boolean) as string[];
  const query = useQuery(
    () => api.get<StockOutList>(`/stock-out${qs({ facilityId: selectedFacility, levels, search: searchQuery.trim() })}`),
    [selectedFacility, levels.join(","), searchQuery],
    levels.length > 0,
  );
  const filteredItems = levels.length ? query.data?.rows ?? [] : [];
  const counts = query.data?.counts ?? { CRITICAL: 0, ELEVATED: 0, NORMAL: 0 };
  const total = counts.CRITICAL + counts.ELEVATED + counts.NORMAL;
  const share = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const analyzeNow = async () => {
    setAnalyzing(true);
    try {
      const r = await api.post<{ analysed: number }>("/stock-out/analyze", { facilityId: selectedFacility || null });
      query.reload();
      onNotify?.(`Stock-out analysis refreshed for ${r.analysed} product/facility pairs.`);
    } catch (e) { onNotify?.(`Analysis failed: ${e instanceof Error ? e.message : "error"}`); } finally { setAnalyzing(false); }
  };

  return (
    <div id="stock-out-prediction-view" className="space-y-6">
      {/* View Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#c4c6cf] pb-4">
        <div>
          <h1 className="font-serif-title font-bold text-[28px] text-[#000a1e] tracking-tight">
            AI Stock-Out Prediction
          </h1>
          <p className="text-[14px] text-[#44474e] mt-0.5">
            Real-time risk scoring, inventory depletion forecasts, and supply line alerts.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {can("analytics:run") && (
            <button
              id="stockout-analyze-btn"
              onClick={analyzeNow}
              disabled={analyzing}
              className="flex items-center gap-1.5 bg-white hover:bg-[#f2f4f7] disabled:opacity-60 text-[#000a1e] border border-[#74777f] px-3.5 py-2 rounded-lg text-xs font-bold transition-all"
            >
              <span className={`material-symbols-outlined text-[16px] ${analyzing ? "animate-spin" : ""}`}>sync</span>
              <span>{analyzing ? "Analyzing…" : "Re-run Analysis"}</span>
            </button>
          )}
          <button
            id="stockout-export-btn"
            onClick={onExportReport}
            className="flex items-center gap-1.5 bg-white hover:bg-[#f2f4f7] text-[#000a1e] border border-[#74777f] px-3.5 py-2 rounded-lg text-xs font-bold transition-all shadow-xs"
          >
            <span className="material-symbols-outlined text-[16px]">download</span>
            <span>Export Report</span>
          </button>

          <button
            id="create-alert-btn"
            onClick={onCreateAlert}
            className="flex items-center gap-1.5 bg-[#000a1e] hover:bg-[#002147] text-white px-4 py-2 rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95"
          >
            <span className="material-symbols-outlined text-[16px]">notifications_active</span>
            <span>Create Alert</span>
          </button>
        </div>
      </div>

      {/* 3 KPI Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Card 1: Critical Risk */}
        <div className="bg-white p-5 rounded-xl border border-[#c4c6cf] shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[12px] font-medium text-[#74777f]">Critical Risk Assets</span>
            <div className="text-[28px] font-bold text-[#ba1a1a] mt-1 font-serif-title">{counts.CRITICAL}</div>
            <div className="text-[11px] text-[#ba1a1a] font-semibold flex items-center gap-1 mt-0.5">
              <span className="material-symbols-outlined text-[14px]">emergency_home</span>
              <span>Cover is shorter than supplier lead time</span>
            </div>
          </div>
          <div className="w-12 h-12 rounded-xl bg-[#ffdad6] flex items-center justify-center text-[#ba1a1a]">
            <span className="material-symbols-outlined text-[26px]">emergency</span>
          </div>
        </div>

        {/* Card 2: Elevated Risk */}
        <div className="bg-white p-5 rounded-xl border border-[#c4c6cf] shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[12px] font-medium text-[#74777f]">Elevated Risk</span>
            <div className="text-[28px] font-bold text-[#002147] mt-1 font-serif-title">{counts.ELEVATED}</div>
            <div className="text-[11px] text-[#44474e] mt-0.5 font-medium">
              Cover is inside lead time + 7-day buffer
            </div>
          </div>
          <div className="w-12 h-12 rounded-xl bg-[#aec7f6]/30 flex items-center justify-center text-[#002147]">
            <span className="material-symbols-outlined text-[26px]">warning</span>
          </div>
        </div>

        {/* Card 3: Normal Supply with Donut chart */}
        <div className="bg-white p-5 rounded-xl border border-[#c4c6cf] shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[12px] font-medium text-[#74777f]">Normal Supply</span>
            <div className="text-[28px] font-bold text-[#006e6e] mt-1 font-serif-title">{share(counts.NORMAL)}%</div>
            <div className="text-[11px] text-[#006e6e] font-semibold mt-0.5">
              {counts.NORMAL} of {total} product/facility pairs
            </div>
          </div>
          <div className="relative w-12 h-12">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 36 36">
              <path
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                fill="none"
                stroke="#eceef1"
                strokeWidth="3.5"
              />
              <path
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                fill="none"
                stroke="#006e6e"
                strokeWidth="3.5"
                strokeDasharray={`${share(counts.NORMAL)}, 100`}
                strokeLinecap="round"
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-[#006e6e]">
              {share(counts.NORMAL)}%
            </span>
          </div>
        </div>
      </div>

      {/* 12-Column Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Filter & Distribution Panel (col-span-4) */}
        <div className="lg:col-span-4 space-y-6">
          {/* Filters Card */}
          <div className="bg-white p-5 rounded-xl border border-[#c4c6cf] shadow-xs space-y-4">
            <h2 className="font-serif-title font-bold text-[16px] text-[#000a1e] border-b border-[#eceef1] pb-2">
              Filter Parameters
            </h2>

            <div>
              <label className="text-xs font-semibold text-[#44474e] block mb-1.5">
                Search Inventory
              </label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="Medicine name, SKU or NDC..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 text-xs bg-[#f7f9fc] border border-[#c4c6cf] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#000a1e]/20"
                />
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[16px] text-[#74777f]">
                  search
                </span>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-[#44474e] block mb-1.5">
                Facility Node
              </label>
              <select
                value={selectedFacility}
                onChange={(e) => setSelectedFacility(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#f7f9fc] border border-[#c4c6cf] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#000a1e]/20 text-[#191c1e] font-medium"
              >
                <option value="">All my facilities</option>
                {user?.facilities.map((fac) => (
                  <option key={fac.id} value={fac.id}>{fac.name}</option>
                ))}
              </select>
            </div>

            <div className="pt-2 border-t border-[#eceef1]">
              <label className="text-xs font-semibold text-[#44474e] block mb-2">Risk Level</label>
              <div className="space-y-2 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={filterCritical}
                    onChange={(e) => setFilterCritical(e.target.checked)}
                    className="rounded text-[#ba1a1a] focus:ring-[#ba1a1a]"
                  />
                  <span className="text-[#ba1a1a] font-semibold">Critical (score ≥ 80)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={filterElevated}
                    onChange={(e) => setFilterElevated(e.target.checked)}
                    className="rounded text-[#002147] focus:ring-[#002147]"
                  />
                  <span className="text-[#002147] font-semibold">Elevated (score 50–79)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={filterNormal}
                    onChange={(e) => setFilterNormal(e.target.checked)}
                    className="rounded text-[#006a6a] focus:ring-[#006a6a]"
                  />
                  <span className="text-[#44474e]">Normal (score &lt; 50)</span>
                </label>
              </div>
            </div>
          </div>

          {/* Risk Distribution Chart */}
          <div className="bg-white p-5 rounded-xl border border-[#c4c6cf] shadow-xs">
            <h2 className="font-serif-title font-bold text-[16px] text-[#000a1e] mb-3">
              Risk Distribution
            </h2>
            <div className="space-y-3 text-xs">
              <div>
                <div className="flex justify-between font-medium mb-1">
                  <span className="text-[#ba1a1a]">Critical ({counts.CRITICAL})</span>
                  <span className="font-mono text-[#74777f]">{share(counts.CRITICAL)}%</span>
                </div>
                <div className="w-full bg-[#eceef1] h-2 rounded-full overflow-hidden">
                  <div className="bg-[#ba1a1a] h-full rounded-full" style={{ width: `${share(counts.CRITICAL)}%` }}></div>
                </div>
              </div>
              <div>
                <div className="flex justify-between font-medium mb-1">
                  <span className="text-[#002147]">Elevated ({counts.ELEVATED})</span>
                  <span className="font-mono text-[#74777f]">{share(counts.ELEVATED)}%</span>
                </div>
                <div className="w-full bg-[#eceef1] h-2 rounded-full overflow-hidden">
                  <div className="bg-[#002147] h-full rounded-full" style={{ width: `${share(counts.ELEVATED)}%` }}></div>
                </div>
              </div>
              <div>
                <div className="flex justify-between font-medium mb-1">
                  <span className="text-[#006e6e]">Normal ({counts.NORMAL})</span>
                  <span className="font-mono text-[#74777f]">{share(counts.NORMAL)}%</span>
                </div>
                <div className="w-full bg-[#eceef1] h-2 rounded-full overflow-hidden">
                  <div className="bg-[#006e6e] h-full rounded-full" style={{ width: `${share(counts.NORMAL)}%` }}></div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Predicted Stock-Outs Table (col-span-8) */}
        <div className="lg:col-span-8 bg-white rounded-xl border border-[#c4c6cf] shadow-xs overflow-hidden">
          <div className="p-4 border-b border-[#c4c6cf] bg-[#f7f9fc] flex items-center justify-between">
            <div>
              <h2 className="font-serif-title font-bold text-[17px] text-[#000a1e]">
                Predicted Stock-Outs (Next 14 Days)
              </h2>
              <span className="text-xs text-[#74777f]">
                Algorithmic trigger: Depletion speed exceeds safe delivery lead times.
              </span>
            </div>
            <span className="text-xs bg-[#ffdad6] text-[#93000a] font-bold px-2.5 py-1 rounded-full">
              {filteredItems.filter((i) => i.level === "CRITICAL").length} Urgent Restocks
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#f2f4f7] border-b border-[#c4c6cf] text-[#44474e] font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Medicine / NDC</th>
                  <th className="py-3 px-3">Current Stock</th>
                  <th className="py-3 px-3">Consumption</th>
                  <th className="py-3 px-3">Days Left</th>
                  <th className="py-3 px-3">Risk Score</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eceef1]">
                {filteredItems.length === 0 && !query.loading && (
                  <tr><td colSpan={7}><EmptyBlock icon="inventory_2" title={levels.length ? "No products match" : "Select at least one risk level"} hint="Products appear here once they have a stock level configured for a facility." /></td></tr>
                )}
                {filteredItems.map((item) => (
                  <tr key={item.id} className="hover:bg-[#f7f9fc] transition-colors">
                    {/* Medicine name + NDC */}
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-[#191c1e] text-[13px]">{item.name}</div>
                      <div className="text-[11px] font-mono text-[#74777f]">{item.ndc ?? item.sku}</div>
                      <div className="text-[10px] text-[#006e6e]">{item.facility}</div>
                      <div className="text-[10px] text-[#74777f]">Lead time ~{item.leadTimeDays}d · reorder by {item.reorderBy ?? "n/a"}</div>
                    </td>
                    <td className="py-3.5 px-3 font-mono text-[#191c1e]">{f.num(item.available)} {item.unit}{item.incoming > 0 ? ` (+${f.num(item.incoming)} incoming)` : ""}</td>
                    <td className="py-3.5 px-3 font-mono text-[#44474e]">{f.num(item.dailyConsumption, 1)} {item.unit}/d</td>
                    {/* Days left */}
                    <td className="py-3.5 px-3 font-mono font-bold">
                      <span
                        title={item.explanation}
                        className={
                          item.daysRemaining === null ? "text-[#74777f]" : item.daysRemaining <= 6
                            ? "text-[#ba1a1a]"
                            : item.daysRemaining <= 10
                            ? "text-[#002147]"
                            : "text-[#191c1e]"
                        }
                      >
                        {item.daysRemaining === null ? "no use" : `${item.daysRemaining} days`}
                      </span>
                    </td>
                    {/* Risk Score */}
                    <td className="py-3.5 px-3">
                      <div className="flex items-center gap-1.5">
                        <div className="w-12 bg-[#eceef1] h-1.5 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              item.riskScore > 80
                                ? "bg-[#ba1a1a]"
                                : item.riskScore > 50
                                ? "bg-[#002147]"
                                : "bg-[#006e6e]"
                            }`}
                            style={{ width: `${item.riskScore}%` }}
                          ></div>
                        </div>
                        <span className="font-mono text-[11px] font-bold text-[#191c1e]">
                          {item.riskScore}
                        </span>
                      </div>
                    </td>
                    {/* Status Badge */}
                    <td className="py-3.5 px-3">
                      {item.level === "CRITICAL" && (
                        <span className="bg-[#ffdad6] text-[#93000a] text-[10px] font-bold px-2 py-0.5 rounded-full uppercase">
                          Critical
                        </span>
                      )}
                      {item.level === "ELEVATED" && (
                        <span className="bg-[#aec7f6]/30 text-[#002147] text-[10px] font-bold px-2 py-0.5 rounded-full uppercase">
                          Elevated
                        </span>
                      )}
                      {item.level === "NORMAL" && (
                        <span className="bg-[#90efef]/40 text-[#006e6e] text-[10px] font-bold px-2 py-0.5 rounded-full uppercase">
                          Normal
                        </span>
                      )}
                    </td>
                    {/* Action */}
                    <td className="py-3.5 px-4 text-right">
                      {item.level === "CRITICAL" ? (
                        <button
                          onClick={() => onRestockItem?.(item)}
                          className="bg-[#ba1a1a] hover:bg-[#93000a] text-white px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-xs"
                        >
                          Restock
                        </button>
                      ) : (
                        <button
                          onClick={() => onRestockItem?.(item)}
                          className="text-xs text-[#000a1e] font-semibold hover:underline"
                        >
                          Plan Order
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
