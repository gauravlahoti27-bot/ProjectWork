import React, { useMemo, useState } from "react";
import { useAuth } from "../../hooks/useAuth";
import { useFormat } from "../../hooks/useFormat";
import { useQuery } from "../../hooks/useQuery";
import { api, qs } from "../../services/api";
import type { Anomaly } from "../../types";
import { timeAgo } from "../../utils/format";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "../shared/Feedback";

interface AnomalyDetectionViewProps {
  onInvestigate?: (anomaly: Anomaly) => void;
  onNotify?: (message: string) => void;
  refreshKey?: number;
}

interface MapFacility { id: string; name: string; latitude: number | null; longitude: number | null }
const KIND_LABEL: Record<string, string> = {
  consumption_spike: "Consumption spike", consumption_drop: "Unusual drop in use", adjustment: "Repeated stock adjustments",
  procurement_quantity: "Unusually large order", transfer_size: "Unusually large transfer",
};
const PRIORITY: Record<Anomaly["severity"], string> = { HIGH: "High Priority", MEDIUM: "Medium Priority", LOW: "Low Priority" };

const Sparkline: React.FC<{ values: number[]; color: string }> = ({ values, color }) => {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1), min = Math.min(...values, 0);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * 100, 28 - ((v - min) / (max - min || 1)) * 26] as const);
  return (
    <svg className="w-full h-full" viewBox="0 0 100 30" preserveAspectRatio="none" role="img" aria-label="Recent daily values">
      <path d={pts.map(([x, y], i) => `${i ? "L" : "M"} ${x.toFixed(1)} ${y.toFixed(1)}`).join(" ")} fill="none" stroke={color} strokeWidth="2.5" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="3" fill="#ba1a1a" />
    </svg>
  );
};

export const AnomalyDetectionView: React.FC<AnomalyDetectionViewProps> = ({ onInvestigate, onNotify, refreshKey = 0 }) => {
  const { facilityId, can } = useAuth();
  const f = useFormat();
  const [activeTab, setActiveTab] = useState<"active" | "resolved">("active");
  const [scanning, setScanning] = useState(false);

  const all = useQuery(() => api.get<Anomaly[]>(`/anomalies${qs({ facilityId })}`), [facilityId, refreshKey]);
  const facilities = useQuery(() => api.get<MapFacility[]>("/facilities"), []);
  const items = all.data ?? [];
  const isOpen = (a: Anomaly) => a.status === "ACTIVE" || a.status === "INVESTIGATING";
  const displayed = items.filter((a) => (activeTab === "active" ? isOpen(a) : !isOpen(a)));
  const openCount = items.filter(isOpen).length;
  const top = useMemo(() => items.filter(isOpen).sort((a, b) => ["HIGH", "MEDIUM", "LOW"].indexOf(a.severity) - ["HIGH", "MEDIUM", "LOW"].indexOf(b.severity))[0], [items]);

  const scan = async () => {
    setScanning(true);
    try {
      const r = await api.post<{ created: number; scannedSeries: number }>("/anomalies/analyze", { facilityId: facilityId || null });
      all.reload();
      onNotify?.(r.created ? `${r.created} new unusual pattern(s) found across ${r.scannedSeries} product/facility series.` : `Scan complete: no new unusual patterns in ${r.scannedSeries} series.`);
    } catch (e) { onNotify?.(`Scan failed: ${e instanceof Error ? e.message : "error"}`); } finally { setScanning(false); }
  };

  // Place facilities on the map from their stored coordinates.
  const placed = useMemo(() => {
    const withGeo = (facilities.data ?? []).filter((x) => x.latitude !== null && x.longitude !== null);
    if (!withGeo.length) return [];
    const lats = withGeo.map((x) => x.latitude!), lons = withGeo.map((x) => x.longitude!);
    const [minLat, maxLat, minLon, maxLon] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)];
    return withGeo.map((x) => ({
      ...x,
      left: 10 + (maxLon === minLon ? 40 : ((x.longitude! - minLon) / (maxLon - minLon)) * 80),
      top: 12 + (maxLat === minLat ? 30 : (1 - (x.latitude! - minLat) / (maxLat - minLat)) * 66),
      open: items.filter((a) => isOpen(a) && a.facility.id === x.id),
    }));
  }, [facilities.data, items]);

  return (
    <div id="anomaly-detection-view" className="space-y-6">
      {/* View Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#c4c6cf] pb-4">
        <div>
          <h1 className="font-serif-title font-bold text-[28px] text-[#000a1e] tracking-tight">AI Anomaly Detection</h1>
          <p className="text-[14px] text-[#44474e] mt-0.5">Statistical surveillance of consumption spikes, stock adjustments, order sizes and transfers. Flags are prompts to investigate, not findings of wrongdoing.</p>
        </div>

        <div className="flex items-center gap-3">
          {can("anomaly:manage") && (
            <button id="anomaly-scan-btn" onClick={scan} disabled={scanning} className="flex items-center gap-1.5 bg-white hover:bg-[#f2f4f7] disabled:opacity-60 text-[#000a1e] border border-[#74777f] px-3.5 py-2 rounded-lg text-xs font-bold transition-all">
              <span className={`material-symbols-outlined text-[16px] ${scanning ? "animate-spin" : ""}`}>{scanning ? "sync" : "radar"}</span>
              <span>{scanning ? "Scanning…" : "Run Scan"}</span>
            </button>
          )}
          <div className="flex items-center bg-[#eceef1] p-1 rounded-xl border border-[#c4c6cf]">
            <button onClick={() => setActiveTab("active")} className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${activeTab === "active" ? "bg-[#ba1a1a] text-white shadow-xs" : "text-[#44474e] hover:text-[#191c1e]"}`}>
              <span>Open Alerts</span>
              <span className="bg-white/20 text-white text-[10px] px-1.5 py-0.2 rounded-full font-mono">{openCount}</span>
            </button>
            <button onClick={() => setActiveTab("resolved")} className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${activeTab === "resolved" ? "bg-[#000a1e] text-white shadow-xs" : "text-[#44474e] hover:text-[#191c1e]"}`}>
              <span>Closed</span>
              <span className="bg-white/20 text-white text-[10px] px-1.5 py-0.2 rounded-full font-mono">{items.length - openCount}</span>
            </button>
          </div>
        </div>
      </div>

      {all.loading && !all.data ? <LoadingBlock label="Loading anomalies…" /> : all.error ? <ErrorBlock message={all.error} onRetry={all.reload} /> : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Anomaly Cards */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-serif-title font-bold text-[18px] text-[#000a1e]">{activeTab === "active" ? "Patterns Needing Review" : "Reviewed and Resolved"}</h2>
              <span className="text-xs text-[#74777f]">Rule: z-score ≥ 3 and ≥ 25% deviation</span>
            </div>

            {displayed.length === 0 && (
              <div className="bg-white rounded-xl border border-[#c4c6cf]"><EmptyBlock icon="verified" title={activeTab === "active" ? "No open anomalies" : "Nothing closed yet"} hint={activeTab === "active" ? "Run a scan to check the latest consumption, adjustments, orders and transfers." : undefined} /></div>
            )}

            {displayed.map((item) => (
              <div key={item.id} className="bg-white rounded-xl border border-[#c4c6cf] p-5 shadow-xs hover:shadow-md transition-all space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {item.severity === "HIGH" ? (
                      <span className="bg-[#ffdad6] text-[#93000a] text-[10px] font-bold px-2 py-0.5 rounded-full uppercase flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-[#ba1a1a]"></span>High Priority</span>
                    ) : (
                      <span className="bg-[#aec7f6]/30 text-[#002147] text-[10px] font-bold px-2 py-0.5 rounded-full uppercase">{PRIORITY[item.severity]}</span>
                    )}
                    <span className="text-[11px] text-[#74777f]">Detected {timeAgo(item.detectedAt)}</span>
                    {item.status !== "ACTIVE" && <span className="text-[10px] font-bold text-[#006e6e] bg-[#90efef]/30 px-2 py-0.5 rounded-full uppercase">{item.status.toLowerCase()}</span>}
                  </div>
                  <div className={`flex items-center gap-1 text-xs font-bold font-mono ${item.deviationPct >= 0 ? "text-[#ba1a1a]" : "text-[#002147]"}`}>
                    <span className="material-symbols-outlined text-[16px]">{item.deviationPct >= 0 ? "trending_up" : "trending_down"}</span>
                    <span>{f.pct(item.deviationPct)}</span>
                  </div>
                </div>

                <div>
                  <h3 className="font-serif-title font-bold text-[16px] text-[#000a1e]">{item.product.name} <span className="text-xs font-normal text-[#74777f]">· {item.facility.name}</span></h3>
                  <p className="text-[11px] font-semibold text-[#006e6e] mt-0.5">{KIND_LABEL[item.kind] ?? item.kind}</p>
                  <p className="text-xs text-[#44474e] mt-1 leading-relaxed">{item.explanation}</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-2 border-t border-[#eceef1] items-center">
                  <div className="sm:col-span-5 flex items-center gap-4 text-xs">
                    <div><span className="text-[10px] text-[#74777f] block">Baseline</span><span className="font-bold text-[#191c1e] font-mono">{f.num(item.baseline, 1)}</span></div>
                    <div className="h-6 w-px bg-[#eceef1]"></div>
                    <div><span className="text-[10px] text-[#74777f] block">Observed</span><span className="font-bold text-[#ba1a1a] font-mono">{f.num(item.observed, 1)}</span></div>
                  </div>
                  <div className="sm:col-span-4 h-9"><Sparkline values={item.series} color={item.severity === "HIGH" ? "#ba1a1a" : "#002147"} /></div>
                  <div className="sm:col-span-3 text-right">
                    <button onClick={() => onInvestigate?.(item)} className="w-full sm:w-auto bg-[#f2f4f7] hover:bg-[#000a1e] hover:text-white text-[#000a1e] border border-[#c4c6cf] px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-xs">
                      {activeTab === "active" ? "Investigate" : "View"}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Right Column: Facility map + analysis summary */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-[#000a1e] text-white rounded-xl p-5 border border-[#002147] shadow-md overflow-hidden relative">
              <div className="flex items-center justify-between mb-3 z-10 relative">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[20px] text-[#93f2f2]">hub</span>
                  <h3 className="font-serif-title font-bold text-[16px]">Facility Map</h3>
                </div>
                <span className="bg-[#90efef]/20 text-[#93f2f2] text-[10px] font-bold px-2 py-0.5 rounded-full border border-[#93f2f2]/30">{openCount} open</span>
              </div>
              <div className="h-56 w-full bg-[#001428] rounded-lg relative overflow-hidden border border-white/10">
                <svg className="w-full h-full opacity-30 absolute inset-0" viewBox="0 0 300 200" preserveAspectRatio="none" aria-hidden="true">
                  <pattern id="mapGrid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M 20 0 L 0 0 0 20" fill="none" stroke="#708ab5" strokeWidth="0.5" /></pattern>
                  <rect width="100%" height="100%" fill="url(#mapGrid)" />
                </svg>
                {placed.length === 0 && <div className="absolute inset-0 flex items-center justify-center text-[11px] text-slate-400">No facility coordinates on record</div>}
                {placed.map((p) => (
                  <div key={p.id} className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center" style={{ left: `${p.left}%`, top: `${p.top}%` }}>
                    {p.open.length > 0 ? (
                      <div className="relative">
                        <div className="w-6 h-6 rounded-full bg-[#ba1a1a]/30 animate-ping absolute inset-0"></div>
                        <div className="w-6 h-6 rounded-full bg-[#ba1a1a] text-white flex items-center justify-center text-[10px] font-bold shadow-lg ring-2 ring-white">{p.open.length}</div>
                      </div>
                    ) : <div className="w-4 h-4 rounded-full bg-[#93f2f2] ring-2 ring-white/50"></div>}
                    <span className={`mt-1 text-[9px] font-mono px-1 rounded ${p.open.length ? "bg-[#000a1e]/90 text-white border border-[#ba1a1a]" : "text-slate-300"}`}>{p.name}</span>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between text-[11px] text-slate-300">
                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#ba1a1a]"></span>Open anomalies (count)</span>
                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#93f2f2]"></span>No open anomalies</span>
              </div>
            </div>

            <div className="bg-[#90efef]/20 p-5 rounded-xl border border-[#90efef]/60 shadow-xs space-y-3">
              <div className="flex items-center gap-2 text-[#006e6e]">
                <span className="material-symbols-outlined text-[20px]">psychology</span>
                <h3 className="font-serif-title font-bold text-[16px] text-[#000a1e]">Analysis Summary</h3>
              </div>
              {top ? (
                <>
                  <p className="text-xs text-[#191c1e] leading-relaxed"><b>{top.product.name}</b> at {top.facility.name}: {KIND_LABEL[top.kind] ?? top.kind}, detected by <span className="font-mono">{top.method}</span>.</p>
                  <p className="text-xs text-[#44474e]">The data cannot say <i>why</i> this happened. Suggested next steps:</p>
                  <ul className="text-xs text-[#44474e] list-disc pl-4 space-y-1">{top.suggestedSteps.slice(0, 3).map((s) => <li key={s}>{s}</li>)}</ul>
                  <div className="pt-2">
                    <button onClick={() => onInvestigate?.(top)} className="w-full py-2.5 rounded-lg text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 bg-[#000a1e] hover:bg-[#002147] text-white active:scale-95">
                      <span className="material-symbols-outlined text-[16px]">troubleshoot</span><span>Start Investigation</span>
                    </button>
                  </div>
                </>
              ) : <p className="text-xs text-[#44474e]">No open anomalies. The latest scan found nothing outside the expected range.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
