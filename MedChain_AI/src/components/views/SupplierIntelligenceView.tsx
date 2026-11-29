import React, { useMemo, useState } from "react";
import { useAuth } from "../../hooks/useAuth";
import { useFormat } from "../../hooks/useFormat";
import { useQuery } from "../../hooks/useQuery";
import { api } from "../../services/api";
import type { SupplierItem } from "../../types";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "../shared/Feedback";

const Line: React.FC<{ values: number[]; stroke?: string }> = ({ values, stroke = "#006e6e" }) => {
  if (values.length < 2) return <div className="text-[10px] text-[#74777f] pt-1">Not enough history to chart</div>;
  const max = Math.max(...values, 1), min = Math.min(...values, 0);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * 100, 28 - ((v - min) / (max - min || 1)) * 26] as const);
  return (
    <svg className="w-full h-full" viewBox="0 0 100 30" preserveAspectRatio="none" role="img" aria-label="Monthly on-time delivery rate">
      <path d={pts.map(([x, y], i) => `${i ? "L" : "M"} ${x.toFixed(1)} ${y.toFixed(1)}`).join(" ")} fill="none" stroke={stroke} strokeWidth="2.5" strokeLinecap="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="3" fill={stroke} />
    </svg>
  );
};
const initialsOf = (s: string) => s.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const avg = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null; };

interface SupplierIntelligenceViewProps {
  onNewAssessment?: () => void;
  onExportReport?: () => void;
  onNotify?: (message: string) => void;
  refreshKey?: number;
}

export const SupplierIntelligenceView: React.FC<SupplierIntelligenceViewProps> = ({
  onNewAssessment,
  onExportReport,
  onNotify,
  refreshKey = 0,
}) => {
  const { can } = useAuth();
  const f = useFormat();
  const data = useQuery(() => api.get<SupplierItem[]>("/suppliers"), [refreshKey]);
  const suppliers = data.data ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const filteredSuppliers = suppliers.filter(
    (s) =>
      s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.category.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (s.metrics.grade ?? "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  const selectedSupplier = suppliers.find((s) => s.id === selectedId) ?? suppliers[0] ?? null;
  const portfolio = useMemo(() => {
    const months = new Map<string, number[]>();
    suppliers.forEach((s) => s.metrics.monthlyOnTime.forEach((m) => months.set(m.month, [...(months.get(m.month) ?? []), m.onTimeRate])));
    return {
      onTime: avg(suppliers.map((s) => s.metrics.onTimeRate)),
      delay: avg(suppliers.map((s) => s.metrics.avgDelayDays)),
      deliveries: suppliers.reduce((a, s) => a + s.metrics.deliveries, 0),
      compliance: avg(suppliers.map((s) => s.assessment?.complianceScore ?? null)),
      assessed: suppliers.filter((s) => s.assessment).length,
      active: suppliers.filter((s) => s.active).length,
      contracts: suppliers.reduce((a, s) => a + s.activeContracts, 0),
      expiring: suppliers.filter((s) => s.contractExpiresInDays !== null && s.contractExpiresInDays <= 60).length,
      monthly: [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => avg(v) ?? 0),
    };
  }, [suppliers]);
  if (data.loading && !data.data) return <LoadingBlock label="Loading suppliers…" />;
  if (data.error) return <ErrorBlock message={data.error} onRetry={data.reload} />;

  return (
    <div id="supplier-intelligence-view" className="space-y-6">
      {/* View Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#c4c6cf] pb-4">
        <div>
          <h1 className="font-serif-title font-bold text-[28px] text-[#000a1e] tracking-tight">
            Supplier Intelligence
          </h1>
          <p className="text-[14px] text-[#44474e] mt-0.5">
            Delivery reliability calculated from real delivery records, plus manually recorded compliance assessments.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            id="supplier-export-btn"
            onClick={onExportReport}
            className="flex items-center gap-1.5 bg-white hover:bg-[#f2f4f7] text-[#000a1e] border border-[#74777f] px-3.5 py-2 rounded-lg text-xs font-bold transition-all shadow-xs"
          >
            <span className="material-symbols-outlined text-[16px]">download</span>
            <span>Export Report</span>
          </button>

          <button
            id="new-assessment-btn"
disabled={!can("suppliers:write")}
            onClick={onNewAssessment}
            className="flex items-center gap-1.5 bg-[#000a1e] hover:bg-[#002147] text-white px-4 py-2 rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95"
          >
            <span className="material-symbols-outlined text-[16px]">add_chart</span>
            <span>New Assessment</span>
          </button>
        </div>
      </div>

      {/* 4 Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Delivery Reliability */}
        <div className="bg-white p-5 rounded-xl border border-[#c4c6cf] shadow-xs flex flex-col justify-between">
          <div>
            <span className="text-[12px] font-medium text-[#74777f]">Delivery Reliability</span>
            <div className="text-[26px] font-bold text-[#000a1e] mt-1 tracking-tight font-serif-title">
              {portfolio.onTime !== null ? `${portfolio.onTime}%` : "—"}
            </div>
            <div className="text-[11px] text-[#006e6e] font-semibold flex items-center gap-0.5 mt-0.5">
              <span className="material-symbols-outlined text-[14px]">trending_up</span>
              <span>average on-time rate, last 12 months</span>
            </div>
          </div>
          <div className="h-7 mt-3">
            <Line values={portfolio.monthly} />
          </div>
        </div>

        {/* Card 2: Lead Delay */}
        <div className="bg-white p-5 rounded-xl border border-[#c4c6cf] shadow-xs flex flex-col justify-between">
          <div>
            <span className="text-[12px] font-medium text-[#74777f]">Lead Delay</span>
            <div className="text-[26px] font-bold text-[#000a1e] mt-1 tracking-tight font-serif-title">
              {portfolio.delay !== null ? `${portfolio.delay} Days` : "—"}
            </div>
            <div className="text-[11px] text-[#006e6e] font-semibold flex items-center gap-0.5 mt-0.5">
              <span className="material-symbols-outlined text-[14px]">trending_down</span>
              <span>average days late per delivery</span>
            </div>
          </div>
          <div className="text-[10px] text-[#74777f] font-mono mt-3">{portfolio.deliveries} deliveries analysed</div>
          </div>

        {/* Card 3: Quality Compliance (manual) */}
        <div className="bg-white p-5 rounded-xl border border-[#c4c6cf] shadow-xs flex flex-col justify-between">
          <div>
            <span className="text-[12px] font-medium text-[#74777f]">Quality Compliance</span>
            <div className="text-[26px] font-bold text-[#000a1e] mt-1 tracking-tight font-serif-title">
              {portfolio.compliance !== null ? `${portfolio.compliance}%` : "—"}
            </div>
            <div className="text-[11px] text-[#44474e] mt-0.5 font-medium">
              {portfolio.assessed} of {suppliers.length} suppliers assessed
            </div>
          </div>
          <div className="w-full bg-[#eceef1] h-1.5 rounded-full overflow-hidden mt-4">
            <div className="bg-[#006e6e] h-full rounded-full" style={{ width: `${portfolio.compliance ?? 0}%` }}></div>
          </div>
        </div>

        {/* Card 4: Active Suppliers */}
        <div className="bg-white p-5 rounded-xl border border-[#c4c6cf] shadow-xs flex flex-col justify-between">
          <div>
            <span className="text-[12px] font-medium text-[#74777f]">Active Suppliers</span>
            <div className="text-[26px] font-bold text-[#000a1e] mt-1 tracking-tight font-serif-title">
              {portfolio.active}
            </div>
            <div className="text-[11px] text-[#44474e] mt-0.5 font-medium">
              {portfolio.contracts} active contracts
            </div>
          </div>
          <div className="text-[10px] text-[#74777f] font-mono mt-3">
            {portfolio.expiring} contract(s) expiring within 60 days
          </div>
        </div>
      </div>

      {/* 12-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Scorecard Matrix (col-span-8) */}
        <div className="lg:col-span-8 bg-white rounded-xl border border-[#c4c6cf] shadow-xs overflow-hidden">
          <div className="p-4 border-b border-[#c4c6cf] bg-[#f7f9fc] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-serif-title font-bold text-[17px] text-[#000a1e]">
              Supplier Scorecard Matrix
            </h2>

            <div className="relative">
              <input
                type="text"
                placeholder="Filter vendor..." aria-label="Filter vendors"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-[#c4c6cf] rounded-lg focus:outline-none focus:ring-1 focus:ring-[#000a1e] w-52"
              />
              <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[16px] text-[#74777f]">
                search
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#f2f4f7] border-b border-[#c4c6cf] text-[#44474e] font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Vendor Name</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3">Reliability score</th>
                  <th className="py-3 px-3">Avg delay</th>
                  <th className="py-3 px-3">Compliance (manual)</th>
                  <th className="py-3 px-3 text-right">Grade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eceef1]">
                {filteredSuppliers.map((item) => {
                  const isSelected = selectedSupplier?.id === item.id;
                  return (
                    <tr
                      key={item.id}
                      onClick={() => setSelectedId(item.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? "bg-[#aec7f6]/20 font-medium" : "hover:bg-[#f7f9fc]"
                      }`}
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded bg-[#002147] text-white flex items-center justify-center font-bold text-[11px] font-mono">
                            {initialsOf(item.name)}
                          </div>
                          <span className="font-semibold text-[#191c1e] text-[13px]">
                            {item.name}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-[#44474e]">{item.category}</td>
                      <td className="py-3.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-[#191c1e]">{item.metrics.reliability ?? "n/a"}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 font-mono text-[#44474e]">{item.metrics.avgDelayDays !== null ? `${item.metrics.avgDelayDays} Days` : "n/a"}</td>
                      <td className="py-3.5 px-3 font-mono text-[#006e6e] font-semibold">
                        {item.assessment ? `${item.assessment.complianceScore}%` : "Not assessed"}
                      </td>
                      <td className="py-3.5 px-3 text-right">
                        <span
                          className={`font-mono font-bold text-xs px-2 py-0.5 rounded-full ${
                            item.metrics.grade === "A+"
                              ? "bg-[#90efef]/50 text-[#006e6e]"
                              : item.metrics.grade === "A"
                              ? "bg-[#aec7f6]/40 text-[#002147]"
                              : item.metrics.grade === "B"
                              ? "bg-[#e0e3e6] text-[#191c1e]"
                              : "bg-[#ffdad6] text-[#93000a]"
                          }`}
                        >
                          {item.metrics.grade ?? "—"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {selectedSupplier && (
        <div className="lg:col-span-4 bg-white rounded-xl border border-[#c4c6cf] p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-[#eceef1] pb-3">
            <h2 className="font-serif-title font-bold text-[16px] text-[#000a1e]">
              Top Vendor Profile
            </h2>
            <span className="text-[10px] text-[#74777f] font-mono">ID: {selectedSupplier.code}</span>
          </div>

          {/* Profile Header */}
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-[#002147] text-white flex items-center justify-center font-bold text-base font-mono shadow-sm">
              {initialsOf(selectedSupplier.name)}
            </div>
            <div>
              <h3 className="font-serif-title font-bold text-[17px] text-[#000a1e] leading-tight">
                {selectedSupplier.name}
              </h3>
              <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                {[selectedSupplier.category, selectedSupplier.tier, `${selectedSupplier.metrics.deliveries} deliveries`].filter(Boolean).map((tag, idx) => (
                  <span
                    key={idx}
                    className="text-[10px] bg-[#f2f4f7] text-[#44474e] px-2 py-0.2 rounded font-medium border border-[#c4c6cf]"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* 6-Month On-Time Delivery (calculated) Chart */}
          <div className="p-3.5 bg-[#f7f9fc] rounded-lg border border-[#eceef1]">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold text-[#44474e]">
                6-Month Compliance History
              </span>
              <span className="text-[11px] font-bold text-[#006e6e] font-mono">
                {selectedSupplier.metrics.onTimeRate !== null ? `${selectedSupplier.metrics.onTimeRate}% overall` : "n/a"}
              </span>
            </div>
            <div className="h-16 w-full">
              <Line values={selectedSupplier.metrics.monthlyOnTime.map((m) => m.onTimeRate)} />
            </div>
            <div className="flex justify-between text-[9px] text-[#74777f] font-mono mt-1">
              {selectedSupplier.metrics.monthlyOnTime.map((m) => <span key={m.month}>{m.month.slice(2)}</span>)}
            </div>
          </div>

          {/* Key Operational Stats */}
          <div className="space-y-2.5 text-xs">
            <div className="flex justify-between py-1 border-b border-[#eceef1]">
              <span className="text-[#74777f]">Active Contracts</span>
              <span className="font-bold text-[#191c1e] font-mono">{selectedSupplier.activeContracts} Active</span>
            </div>
            <div className="flex justify-between py-1 border-b border-[#eceef1]">
              <span className="text-[#74777f]">Order Fulfilment (calculated)</span>
              <span className="font-bold text-[#006e6e] font-mono">{selectedSupplier.metrics.fulfilmentRate !== null ? `${selectedSupplier.metrics.fulfilmentRate}%` : "n/a"}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-[#eceef1]">
              <span className="text-[#74777f]">Return Rate</span>
              <span className="font-bold text-[#191c1e] font-mono">{selectedSupplier.metrics.returnRate !== null ? `${selectedSupplier.metrics.returnRate}%` : "n/a"}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-[#eceef1]">
              <span className="text-[#74777f]">Contract Expiry</span>
              <span className="font-bold text-[#191c1e] font-mono">{f.date(selectedSupplier.contractExpiry)}</span>
            </div>
          </div>

          {/* Primary Contact Action */}
          <div className="pt-2">
            <button
              onClick={() => { const c = selectedSupplier.primaryContact; if (c?.email) window.location.href = `mailto:${c.email}`; else onNotify?.(`No email address is on record for ${c?.name ?? "this supplier"}.`); }}
              className="w-full bg-[#000a1e] hover:bg-[#002147] text-white py-2 rounded-lg text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 active:scale-95"
            >
              <span className="material-symbols-outlined text-[16px]">mail</span>
              <span>Contact {selectedSupplier.primaryContact?.name ?? "supplier"}</span>
            </button>
          </div>
        </div>
)}
      </div>
    </div>
  );
};
