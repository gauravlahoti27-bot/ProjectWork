import React, { useEffect, useState } from "react";
import { Sidebar } from "./components/Sidebar";
import { Header } from "./components/Header";
import { AiCopilotDrawer } from "./components/AiCopilotDrawer";
import { LoginView } from "./components/shared/LoginView";
import { LoadingBlock } from "./components/shared/Feedback";
import { DemandForecastingView } from "./components/views/DemandForecastingView";
import { StockOutPredictionView } from "./components/views/StockOutPredictionView";
import { ProcurementView } from "./components/views/ProcurementView";
import { AnomalyDetectionView } from "./components/views/AnomalyDetectionView";
import { ExpiryWastageView } from "./components/views/ExpiryWastageView";
import { SupplierIntelligenceView } from "./components/views/SupplierIntelligenceView";

import { RedistributeModal } from "./components/modals/RedistributeModal";
import { PurchaseOrderDialog } from "./components/modals/PurchaseOrderDialog";
import { InvestigateAnomalyModal } from "./components/modals/InvestigateAnomalyModal";
import { CreateAlertModal } from "./components/modals/CreateAlertModal";
import { NewAssessmentModal } from "./components/modals/NewAssessmentModal";
import { ExportReportModal } from "./components/modals/ExportReportModal";

import { useAuth } from "./hooks/useAuth";
import { api, qs } from "./services/api";
import type { Anomaly, BatchRow, FontSize, ForecastRow, PoDraft, PurchaseOrder, Recommendation, StockOutRow, ViewTab } from "./types";

export const App: React.FC = () => {
  const { user, loading, can, facilityId } = useAuth();

  const allowed: ViewTab[] = ([
    can("analytics:run") && "ai-demand-forecasting",
    can("analytics:run") && "ai-stock-out-prediction",
    can("procurement:read") && "ai-procurement-recommendations",
    can("analytics:run") && "ai-anomaly-detection",
    can("inventory:read") && "expiry-wastage-prediction",
    can("suppliers:read") && "supplier-intelligence",
  ].filter(Boolean) as ViewTab[]);

  const [activeTab, setActiveTab] = useState<ViewTab>("ai-demand-forecasting");
  const [fontSize, setFontSize] = useState<FontSize>("md");
  const [copilotOpen, setCopilotOpen] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const bump = () => setRefreshKey((k) => k + 1);

  // Modals
  const [poDraft, setPoDraft] = useState<PoDraft | null>(null);
  const [poOrder, setPoOrder] = useState<PurchaseOrder | null>(null);
  const [batchForRedistribution, setBatchForRedistribution] = useState<BatchRow | null>(null);
  const [selectedAnomaly, setSelectedAnomaly] = useState<Anomaly | null>(null);
  const [isCreateAlertOpen, setIsCreateAlertOpen] = useState(false);
  const [isNewAssessmentOpen, setIsNewAssessmentOpen] = useState(false);
  const [exportType, setExportType] = useState<string | null>(null);

  // Global notification banner
  const [systemBanner, setSystemBanner] = useState<string | null>(null);
  const bannerTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showBanner = (msg: string) => {
    setSystemBanner(msg);
    clearTimeout(bannerTimer.current);
    bannerTimer.current = setTimeout(() => setSystemBanner(null), 6000);
  };

  // Land on the first view this role may use
  const allowedKey = allowed.join(",");
  useEffect(() => {
    if (user && allowed.length && !allowed.includes(activeTab)) setActiveTab(allowed[0]);
    if (user && !can("copilot")) setCopilotOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, allowedKey]);

  if (loading) return <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center"><LoadingBlock label="Starting MedChain…" /></div>;
  if (!user) return <LoginView />;

  const getFontSizeClass = () => (fontSize === "sm" ? "text-[13px]" : fontSize === "lg" ? "text-[15.5px]" : "text-[14px]");
  const defaultFacility = () => facilityId || user.facilities[0]?.id || "";

  /** Open the PO dialog for a product, preferring the engine's recommendation (supplier ranking, reasoning). */
  const openDraftFor = async (productId: string, facility: string, fallback: { sku: string; name: string; unit: string; unitCost: number; quantity: number }) => {
    try {
      const recs = await api.get<Recommendation[]>(`/procurement/recommendations${qs({ facilityId: facility })}`);
      const r = recs.find((x) => x.productId === productId && (!facility || x.facilityId === facility));
      if (r) {
        setPoDraft({ productId, facilityId: r.facilityId, facility: r.facility, sku: r.sku, name: r.name, unit: r.unit, quantity: r.suggestedQty, unitCost: r.unitCost, suppliers: r.suppliers, source: "recommendation", reasoning: r.reasoning, level: r.level });
        return;
      }
    } catch { /* fall through to a manual draft */ }
    const fac = user.facilities.find((x) => x.id === facility);
    setPoDraft({ productId, facilityId: facility, facility: fac?.name ?? "", ...fallback, suppliers: [], source: "manual" });
  };

  const handleProcureFromDemand = (row: ForecastRow) =>
    openDraftFor(row.productId, defaultFacility(), { sku: row.sku, name: row.name, unit: row.unit, unitCost: row.unitCost, quantity: Math.max(1, row.shortfall ?? 1) });
  const handleRestockFromStockout = (row: StockOutRow) =>
    openDraftFor(row.productId, row.facilityId, { sku: row.sku, name: row.name, unit: row.unit, unitCost: 0, quantity: Math.max(1, Math.ceil(row.dailyConsumption * 30)) });

  const openTab = (tab: ViewTab) => { if (allowed.includes(tab)) setActiveTab(tab); };
  const copilotActions: Record<string, ViewTab> = {
    open_stockout: "ai-stock-out-prediction", open_expiry: "expiry-wastage-prediction", open_anomaly: "ai-anomaly-detection",
    open_procurement: "ai-procurement-recommendations", open_suppliers: "supplier-intelligence", open_forecast: "ai-demand-forecasting",
  };

  return (
    <div id="medchain-app-root" className={`min-h-screen bg-[#F4F6F9] text-[#191c1e] flex flex-col font-sans transition-all duration-150 ${getFontSizeClass()}`}>
      <Sidebar activeTab={activeTab} allowedTabs={allowed} onSelectTab={(tab) => setActiveTab(tab)} fontSize={fontSize} onChangeFontSize={(size) => setFontSize(size)} />

      <div className={`flex-1 flex flex-col pl-72 transition-all duration-300 ${copilotOpen ? "pr-80" : "pr-0"}`}>
        <Header copilotOpen={copilotOpen} onToggleCopilot={() => setCopilotOpen(!copilotOpen)} onNavigate={openTab} refreshKey={refreshKey} />

        {systemBanner && (
          <div role="status" className="mx-8 mt-4 p-3 bg-[#002147] text-white rounded-xl shadow-lg border border-[#708ab5] flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] text-[#93f2f2]">info</span>
              <span>{systemBanner}</span>
            </div>
            <button onClick={() => setSystemBanner(null)} className="text-[#93f2f2] font-bold hover:underline">Dismiss</button>
          </div>
        )}

        <main id="medchain-main-content" className="flex-1 p-8 overflow-y-auto">
          {allowed.length === 0 && <p className="text-sm text-[#44474e]">Your account has no access to any module. Ask an administrator to review your role.</p>}

          {activeTab === "ai-demand-forecasting" && allowed.includes(activeTab) && (
            <DemandForecastingView onProcureItem={handleProcureFromDemand} onExportReport={() => setExportType("inventory-summary")} onNotify={showBanner} />
          )}
          {activeTab === "ai-stock-out-prediction" && allowed.includes(activeTab) && (
            <StockOutPredictionView onRestockItem={handleRestockFromStockout} onCreateAlert={() => setIsCreateAlertOpen(true)} onExportReport={() => setExportType("stock-out-risk")} onNotify={showBanner} />
          )}
          {activeTab === "ai-procurement-recommendations" && allowed.includes(activeTab) && (
            <ProcurementView onReviewDraft={setPoDraft} onOpenOrder={setPoOrder} onNotify={showBanner} refreshKey={refreshKey} onChanged={bump} />
          )}
          {activeTab === "ai-anomaly-detection" && allowed.includes(activeTab) && (
            <AnomalyDetectionView onInvestigate={(a) => setSelectedAnomaly(a)} onNotify={showBanner} refreshKey={refreshKey} />
          )}
          {activeTab === "expiry-wastage-prediction" && allowed.includes(activeTab) && (
            <ExpiryWastageView onOpenRedistributeModal={(b) => setBatchForRedistribution(b)} onNotify={showBanner} refreshKey={refreshKey} onChanged={bump} />
          )}
          {activeTab === "supplier-intelligence" && allowed.includes(activeTab) && (
            <SupplierIntelligenceView onNewAssessment={() => setIsNewAssessmentOpen(true)} onExportReport={() => setExportType("supplier-performance")} onNotify={showBanner} refreshKey={refreshKey} />
          )}
        </main>
      </div>

      {can("copilot") && (
        <AiCopilotDrawer isOpen={copilotOpen} onClose={() => setCopilotOpen(false)} activeTab={activeTab} onTriggerAction={(type) => { const t = copilotActions[type]; if (t) openTab(t); }} />
      )}

      {(poDraft || poOrder) && (
        <PurchaseOrderDialog draft={poDraft} order={poOrder} onClose={() => { setPoDraft(null); setPoOrder(null); }} onDone={(m) => { showBanner(m); bump(); }} />
      )}
      <RedistributeModal batch={batchForRedistribution} isOpen={!!batchForRedistribution} onClose={() => setBatchForRedistribution(null)} onDone={(m) => { showBanner(m); bump(); }} />
      <InvestigateAnomalyModal anomaly={selectedAnomaly} isOpen={!!selectedAnomaly} onClose={() => setSelectedAnomaly(null)} onChanged={(m) => { showBanner(m); bump(); }} />
      <CreateAlertModal isOpen={isCreateAlertOpen} onClose={() => setIsCreateAlertOpen(false)} onSaved={(m) => { showBanner(m); bump(); }} />
      <NewAssessmentModal isOpen={isNewAssessmentOpen} onClose={() => setIsNewAssessmentOpen(false)} onSaved={(m) => { showBanner(m); bump(); }} />
      <ExportReportModal reportType={exportType} isOpen={!!exportType} onClose={() => setExportType(null)} onDone={showBanner} />
    </div>
  );
};

export default App;
