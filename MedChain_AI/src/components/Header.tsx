import React, { useState } from "react";
import { useAuth } from "../hooks/useAuth";
import { useFormat } from "../hooks/useFormat";
import { useQuery } from "../hooks/useQuery";
import { api } from "../services/api";
import { timeAgo } from "../utils/format";
import type { DashboardSummary, NotificationItem, ViewTab } from "../types";

interface HeaderProps {
  copilotOpen: boolean;
  onToggleCopilot: () => void;
  onNavigate?: (tab: ViewTab) => void;
  refreshKey?: number;
}

const PILL_FOR_ROLE = { SYSTEM_ADMIN: "system_admin", VENDOR: "vendor_partner" } as const;
const TAB_FOR_TYPE: Record<string, ViewTab> = {
  critical_stockout: "ai-stock-out-prediction", low_stock: "ai-stock-out-prediction", expiring_batch: "expiry-wastage-prediction", expired_batch: "expiry-wastage-prediction",
  anomaly: "ai-anomaly-detection", pending_approval: "ai-procurement-recommendations", delivery_delay: "ai-procurement-recommendations", contract_expiry: "supplier-intelligence", alert_rule: "ai-stock-out-prediction",
};

export const Header: React.FC<HeaderProps> = ({
  copilotOpen,
  onToggleCopilot,
  onNavigate,
  refreshKey = 0,
}) => {
  const { user, logout, facilityId, setFacilityId, can } = useAuth();
  const f = useFormat();
  const currentRole: "system_admin" | "hospital_facility" | "vendor_partner" =
    PILL_FOR_ROLE[(user?.role ?? "") as keyof typeof PILL_FOR_ROLE] ?? "hospital_facility";
  const summary = useQuery(() => api.get<DashboardSummary>(`/dashboard/summary${facilityId ? `?facilityId=${facilityId}` : ""}`), [facilityId, refreshKey], user?.role !== "VENDOR");
  const notifs = useQuery(() => api.get<{ unread: number; items: NotificationItem[] }>("/notifications"), [refreshKey]);
  const unread = notifs.data?.unread ?? 0;
  const notifications = (notifs.data?.items ?? []).map((n) => ({ id: n.id, text: `${n.title}: ${n.body}`, time: timeAgo(n.createdAt), unread: !n.readAt, type: n.type }));
  const openNotification = async (n: { id: string; type: string; unread: boolean }) => {
    if (n.unread) { await api.patch(`/notifications/${n.id}/read`).catch(() => undefined); notifs.reload(); }
    setNotifMenuOpen(false);
    const tab = TAB_FOR_TYPE[n.type];
    if (tab) onNavigate?.(tab);
  };
  const markAll = async () => { await api.post("/notifications/read-all").catch(() => undefined); notifs.reload(); };
  const s = summary.data;
  const telemetry = s
    ? [
        `${f.num(s.totalProducts)} products · ${f.num(s.totalUnits)} units on hand · inventory value ${f.moneyCompact(s.inventoryValue)}`,
        `${s.criticalRisks} critical and ${s.elevatedRisks} elevated stock-out risks · ${s.lowStockProducts} products below reorder level`,
        `${s.nearExpiryBatches} batches expire within 90 days (${f.moneyCompact(s.expiryValueAtRisk)} at risk) · ${s.pendingPurchaseOrders.count} purchase orders awaiting approval · ${s.activeAnomalies} open anomalies`,
      ]
    : [user?.role === "VENDOR" ? `Signed in as supplier partner ${user.supplier?.name ?? ""}` : summary.error ? "Live metrics unavailable" : "Loading live inventory metrics…"];

  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [selectedLang, setSelectedLang] = useState("ENGLISH");
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);

  return (
    <header
      id="medchain-header"
      className="sticky top-0 h-20 bg-[#000a1e] z-40 text-white flex items-center px-6 shadow-md border-b border-[#002147]"
    >
      <div className="flex-1 flex flex-col justify-center min-w-0 pr-4">
        {/* Top bar row with Title and Role Switcher */}
        <div className="flex items-center gap-4 flex-wrap">
          <span className="font-serif-title text-[20px] font-bold tracking-tight uppercase text-white shrink-0">
            MedChain AI
          </span>
          <div className="h-4 w-px bg-white/25 hidden sm:block shrink-0"></div>

          {/* Role Navigation Pills */}
          <nav
            id="role-nav-pills"
            className="flex items-center gap-1.5 bg-[#002147] p-1 rounded-lg border border-white/10"
          >
            <button
              id="role-btn-system-admin"
              disabled title="Your role is set by your account" 
              className={`px-3 py-1 text-xs rounded-md transition-all font-medium cursor-default ${
                currentRole === "system_admin"
                  ? "bg-white text-[#000a1e] font-bold shadow-xs"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              System Admin
            </button>
            <button
              id="role-btn-hospital-facility"
              disabled title="Your role is set by your account" 
              className={`px-3 py-1 text-xs rounded-md transition-all font-medium cursor-default ${
                currentRole === "hospital_facility"
                  ? "bg-white text-[#000a1e] font-bold shadow-xs"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              Hospital Facility
            </button>
            <button
              id="role-btn-vendor-partner"
              disabled title="Your role is set by your account" 
              className={`px-3 py-1 text-xs rounded-md transition-all font-medium cursor-default ${
                currentRole === "vendor_partner"
                  ? "bg-white text-[#000a1e] font-bold shadow-xs"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              Vendor Partner
            </button>
          </nav>
        </div>

        {/* Animated Marquee Telemetry Bar */}
        <div className="overflow-hidden h-5 mt-1.5 flex items-center">
          <div className="animate-marquee whitespace-nowrap text-[11px] text-[#93f2f2] flex gap-8 items-center font-mono">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#93f2f2] animate-pulse"></span>
              {telemetry[0]}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#93f2f2] animate-pulse"></span>
              {telemetry[1] ?? ""}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#76d6d5]"></span>
              {telemetry[2] ?? ""}
            </span>
          </div>
        </div>
      </div>

      {/* Right controls: Language, Notifications, Profile, Copilot Toggle */}
      <div className="flex items-center gap-5 ml-4 shrink-0">
        {/* Facility filter (applies to every view; the server enforces access) */}
        {user && user.facilities.length > 1 && (
          <select
            id="header-facility-select"
            aria-label="Facility filter"
            value={facilityId}
            onChange={(e) => setFacilityId(e.target.value)}
            className="bg-[#002147] text-white text-xs rounded-md border border-white/20 px-2 py-1.5 max-w-[11rem] focus:outline-none focus:ring-1 focus:ring-[#93f2f2]"
          >
            <option value="">All my facilities</option>
            {user.facilities.map((fac) => (
              <option key={fac.id} value={fac.id}>{fac.name}</option>
            ))}
          </select>
        )}

        {/* Language Selector */}
        <div className="relative">
          <button
            id="language-select-btn"
            onClick={() => setLangMenuOpen(!langMenuOpen)}
            className="flex items-center gap-1 text-white hover:text-[#93f2f2] transition-colors py-1 text-xs uppercase tracking-wider font-medium"
          >
            <span className="material-symbols-outlined text-[18px]">language</span>
            <span>{selectedLang}</span>
            <span className="material-symbols-outlined text-[14px]">arrow_drop_down</span>
          </button>

          {langMenuOpen && (
            <div className="absolute right-0 top-full mt-2 w-36 bg-[#001b3d] border border-white/20 rounded-lg shadow-xl py-1 z-50">
              {["ENGLISH", "ESPAÑOL", "FRANÇAIS", "DEUTSCH"].map((lang) => (
                <button
                  key={lang}
                  disabled={lang !== "ENGLISH"}
                  title={lang === "ENGLISH" ? undefined : "Translation is not available yet"}
                  onClick={() => {
                    setSelectedLang(lang);
                    setLangMenuOpen(false);
                  }}
                  className={`w-full text-left px-3 py-1.5 text-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                    selectedLang === lang
                      ? "bg-[#002147] text-[#93f2f2] font-bold"
                      : "text-slate-200 hover:bg-white/10"
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Notifications */}
        <div className="relative">
          <button
            id="header-notifications-btn"
            onClick={() => setNotifMenuOpen(!notifMenuOpen)}
            className="relative p-1 text-slate-300 hover:text-[#93f2f2] transition-colors flex items-center justify-center rounded-full hover:bg-white/5"
            title="Notifications"
          >
            <span className="material-symbols-outlined text-[22px]">notifications</span>
            {unread > 0 && <span className="absolute top-0 right-0 w-2.5 h-2.5 rounded-full bg-[#ba1a1a] ring-2 ring-[#000a1e]"></span>}
          </button>

          {notifMenuOpen && (
            <div className="absolute right-0 top-full mt-2 w-80 bg-[#ffffff] text-[#191c1e] rounded-xl shadow-2xl border border-[#c4c6cf] overflow-hidden z-50 animate-in fade-in slide-in-from-top-2">
              <div className="p-3 bg-[#f2f4f7] border-b border-[#e0e3e6] flex items-center justify-between">
                <span className="font-serif-title font-bold text-sm text-[#000a1e]">Notifications</span>
                <span className="text-[11px] bg-[#ffdad6] text-[#93000a] font-bold px-2 py-0.5 rounded-full">
                  {unread} New
                </span>
                {unread > 0 && (
                  <button onClick={markAll} className="text-[11px] text-[#006a6a] font-bold hover:underline ml-2">Mark all read</button>
                )}
              </div>
              <div className="divide-y divide-[#eceef1] max-h-72 overflow-y-auto">
                {notifications.length === 0 && <div className="p-4 text-xs text-[#74777f]">{notifs.loading ? "Loading…" : "No notifications."}</div>}
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    onClick={() => openNotification(n)}
                    className={`p-3 text-xs hover:bg-[#f7f9fc] transition-colors cursor-pointer ${
                      n.unread ? "bg-[#f2f4f7]/70 font-medium" : "text-[#44474e]"
                    }`}
                  >
                    <p className="text-[#191c1e]">{n.text}</p>
                    <span className="text-[10px] text-[#74777f] mt-1 block">{n.time}</span>
                  </div>
                ))}
              </div>
              <div className="p-2 bg-[#f2f4f7] text-center border-t border-[#e0e3e6]">
                <button
                  onClick={() => {
                    setNotifMenuOpen(false);
                    onNavigate?.("ai-stock-out-prediction");
                  }}
                  className="text-xs text-[#006a6a] font-bold hover:underline"
                >
                  Open Stock-Out Alerts
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Profile Avatar */}
        <div
          id="header-user-avatar"
          className="w-8 h-8 rounded-full bg-[#eceef1] flex items-center justify-center text-[#000a1e] border border-white/20 cursor-pointer hover:ring-2 hover:ring-[#93f2f2] transition-all"
          title={user ? `${user.name} (${user.role.replace("_", " ").toLowerCase()})` : ""}
        >
          <span className="material-symbols-outlined text-[18px]">person</span>
        </div>

        <button
          id="header-logout-btn"
          onClick={() => logout()}
          title="Sign out"
          className="p-1 text-slate-300 hover:text-[#93f2f2] transition-colors flex items-center justify-center rounded-full hover:bg-white/5"
        >
          <span className="material-symbols-outlined text-[20px]">logout</span>
        </button>

        {/* Toggle Copilot Drawer if closed */}
        {!copilotOpen && can("copilot") && (
          <button
            id="open-copilot-btn"
            onClick={onToggleCopilot}
            className="flex items-center gap-1.5 bg-[#002147] hover:bg-[#002147]/80 text-[#93f2f2] px-3 py-1.5 rounded-lg border border-[#76d6d5]/40 text-xs font-bold transition-all shadow-sm"
            title="Open AI Copilot"
          >
            <span className="material-symbols-outlined text-[18px] text-[#76d6d5]">smart_toy</span>
            <span>AI Copilot</span>
          </button>
        )}
      </div>
    </header>
  );
};
