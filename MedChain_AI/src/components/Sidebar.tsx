import React from "react";
import { ViewTab, FontSize } from "../types";

interface SidebarProps {
  activeTab: ViewTab;
  allowedTabs?: ViewTab[];
  onSelectTab: (tab: ViewTab) => void;
  fontSize: FontSize;
  onChangeFontSize: (size: FontSize) => void;
}

const NAV_ITEMS: { id: ViewTab; label: string; icon: string }[] = [
  { id: "ai-demand-forecasting", label: "AI Demand Forecasting", icon: "query_stats" },
  { id: "ai-stock-out-prediction", label: "AI Stock-Out Prediction", icon: "warning" },
  { id: "ai-procurement-recommendations", label: "AI Procurement", icon: "shopping_cart_checkout" },
  { id: "ai-anomaly-detection", label: "AI Anomaly Detection", icon: "error" },
  { id: "expiry-wastage-prediction", label: "Expiry & Wastage", icon: "delete_sweep" },
  { id: "supplier-intelligence", label: "Supplier Intelligence", icon: "handshake" },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  allowedTabs,
  onSelectTab,
  fontSize,
  onChangeFontSize,
}) => {
  return (
    <aside
      id="medchain-sidebar"
      className="fixed left-0 top-0 h-full w-72 bg-[#f2f4f7] z-50 flex flex-col border-r border-[#c4c6cf] transition-all duration-300 select-none shadow-sm"
    >
      {/* Brand Header */}
      <div
        id="sidebar-brand-header"
        className="p-4 flex items-center gap-2 border-b border-[#c4c6cf] bg-[#000a1e] text-white h-20 shrink-0 cursor-pointer"
        onClick={() => onSelectTab(allowedTabs?.[0] ?? "ai-demand-forecasting")}
      >
        <div className="w-10 h-10 rounded bg-white flex items-center justify-center shrink-0 shadow-sm">
          <span className="material-symbols-outlined text-[#000a1e] text-[24px]">
            clinical_notes
          </span>
        </div>
        <div className="flex flex-col overflow-hidden">
          <span className="font-serif-title font-bold text-[17px] leading-tight tracking-tight">
            MedChain AI
          </span>
          <span className="text-[10px] uppercase tracking-wider opacity-80 truncate text-slate-300 font-medium">
            Intelligent Inventory
          </span>
        </div>
      </div>

      {/* Navigation List */}
      <nav id="sidebar-nav-list" className="flex-1 px-2 py-3 space-y-1 overflow-y-auto">
        {NAV_ITEMS.filter((item) => !allowedTabs || allowedTabs.includes(item.id)).map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              id={`nav-item-${item.id}`}
              onClick={() => onSelectTab(item.id)}
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded text-left transition-all duration-150 group font-sans text-[13.5px] font-medium ${
                isActive
                  ? "bg-[#000a1e] text-white shadow-sm"
                  : "text-[#44474e] hover:bg-[#e0e3e6] hover:text-[#191c1e]"
              }`}
            >
              <span
                className={`material-symbols-outlined text-[20px] transition-transform group-hover:scale-105 ${
                  isActive ? "text-white" : "text-[#74777f] group-hover:text-[#191c1e]"
                }`}
              >
                {item.icon}
              </span>
              <span className="truncate">{item.label}</span>
              {isActive && (
                <span className="ml-auto w-1.5 h-1.5 rounded-full bg-[#93f2f2] animate-pulse shrink-0"></span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Font Size Adjuster Controls */}
      <div id="sidebar-font-controls" className="p-3 border-t border-[#c4c6cf] bg-[#e6e8eb] shrink-0">
        <div className="flex items-center justify-between px-1 py-1 bg-[#f7f9fc] rounded-full border border-[#c4c6cf] shadow-xs">
          <button
            id="font-size-sm-btn"
            onClick={() => onChangeFontSize("sm")}
            title="Smaller font size"
            className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold transition-all ${
              fontSize === "sm"
                ? "bg-[#000a1e] text-white shadow-xs"
                : "text-[#191c1e] hover:bg-[#e0e3e6]"
            }`}
          >
            A-
          </button>
          <button
            id="font-size-md-btn"
            onClick={() => onChangeFontSize("md")}
            title="Standard font size"
            className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
              fontSize === "md"
                ? "bg-[#000a1e] text-white shadow-xs"
                : "text-[#191c1e] hover:bg-[#e0e3e6]"
            }`}
          >
            A
          </button>
          <button
            id="font-size-lg-btn"
            onClick={() => onChangeFontSize("lg")}
            title="Larger font size"
            className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
              fontSize === "lg"
                ? "bg-[#000a1e] text-white shadow-xs"
                : "text-[#191c1e] hover:bg-[#e0e3e6]"
            }`}
          >
            A+
          </button>
        </div>
      </div>
    </aside>
  );
};
