export type ViewTab =
  | "ai-demand-forecasting"
  | "ai-stock-out-prediction"
  | "ai-procurement-recommendations"
  | "ai-anomaly-detection"
  | "expiry-wastage-prediction"
  | "supplier-intelligence";

export type FontSize = "sm" | "md" | "lg";
export type Role = "SYSTEM_ADMIN" | "HOSPITAL_ADMIN" | "INVENTORY_MANAGER" | "PHARMACIST" | "VENDOR";
export type RiskLevel = "CRITICAL" | "ELEVATED" | "NORMAL";

// ---- session
export interface SessionUser { id: string; name: string; email: string; role: Role; supplier: { id: string; name: string } | null; facilities: { id: string; code: string; name: string }[] }
export interface Me { csrfToken: string; config: { currency: { code: string; locale: string }; aiAvailable: boolean }; user: SessionUser }

// ---- demand forecasting
export interface ForecastRow {
  productId: string; forecastId: string | null; sku: string; name: string; category: string; unit: string; unitCost: number;
  generatedAt: string | null; sufficientData: boolean | null; note: string | null; method: string | null; historyDays: number;
  historicalTotal: number | null; forecastTotal: number | null; variancePct: number | null; backtestAccuracy: number | null;
  availableIncludingIncoming: number; shortfall: number | null; canProcure: boolean;
}
export interface ForecastList {
  horizonDays: number; minHistoryDays: number; modelVersion: string; rows: ForecastRow[];
  summary: { products: number; forecastable: number; avgBacktestAccuracy: number | null; projectedDemandValue: number; peakDay: { date: string; value: number } | null; rising: number };
}
export interface ForecastDetail {
  id: string; method: string; horizonDays: number; sufficientData: boolean; note: string | null; modelVersion: string; confidence: number | null;
  series: { date: string; yhat: number; lo: number; hi: number }[]; history: { date: string; value: number }[]; product: { id: string; name: string; unit: string };
}

// ---- stock-out
export interface StockOutRow {
  id: string; productId: string; facilityId: string; name: string; sku: string; ndc: string | null; category: string; unit: string; facility: string;
  available: number; incoming: number; dailyConsumption: number; daysRemaining: number | null; leadTimeDays: number; riskScore: number; level: RiskLevel;
  reorderBy: string | null; explanation: string; analyzedAt: string;
}
export interface StockOutList { counts: Record<RiskLevel, number>; modelVersion: string; rows: StockOutRow[] }

// ---- procurement
export interface SupplierRank { id: string; name: string; metrics: SupplierMetrics }
export interface Recommendation {
  key: string; productId: string; facilityId: string; facility: string; sku: string; name: string; category: string; unit: string; level: RiskLevel;
  suggestedQty: number; unitCost: number; estCost: number; triggerDate: string | null; burnRate: number; burnTrend: "up" | "flat" | "down";
  available: number; incoming: number; pendingOrders: number; targetStock: number; projectedAvailable: number; reasoning: string;
  suppliers: SupplierRank[]; recommendedSupplier: SupplierRank | null;
}
export type PoStatus = "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "PARTIALLY_RECEIVED" | "COMPLETED" | "CANCELLED" | "REJECTED";
export interface PurchaseOrder {
  id: string; number: string; status: PoStatus; source: string; notes: string | null; facility: { id: string; name: string }; supplier: { id: string; name: string };
  totalCost: number; expectedDate: string | null; createdAt: string; createdById: string; rejectionReason: string | null;
  items: { id: string; productId: string; sku: string; name: string; unit: string; quantity: number; receivedQty: number; unitCost: number }[];
}
/** What the PO dialog needs in order to create a draft. */
export interface PoDraft {
  productId: string; facilityId: string; facility: string; sku: string; name: string; unit: string; quantity: number; unitCost: number;
  suppliers: SupplierRank[]; source: "recommendation" | "manual"; reasoning?: string; level?: RiskLevel;
}

// ---- anomalies
export type AnomalyStatus = "ACTIVE" | "INVESTIGATING" | "REVIEWED" | "RESOLVED";
export interface Anomaly {
  id: string; kind: string; severity: "HIGH" | "MEDIUM" | "LOW"; status: AnomalyStatus; detectedAt: string; resolvedAt: string | null;
  product: { id: string; name: string; unit: string }; facility: { id: string; name: string };
  observed: number; baseline: number; deviationPct: number; method: string; explanation: string; suggestedSteps: string[]; series: number[];
  notes: { id: string; text: string; createdAt: string; userId: string }[];
}

// ---- expiry
export interface BatchRow {
  id: string; productId: string; sku: string; name: string; category: string; unit: string; storage: string; batchNumber: string; facilityId: string; facility: string;
  expiryDate: string; daysToExpiry: number; level: "EXPIRED" | "CRITICAL" | "WARNING" | "WATCH" | "OK"; quantity: number; unitCost: number; value: number;
  dailyConsumption: number; quantityAtRisk: number; valueAtRisk: number; slowMoving: boolean; canRedistribute: boolean;
}
export interface ExpiryList { rows: BatchRow[]; summary: { valueAtRisk: number; batchesNearExpiry: number; critical: number; expiredBatches: number; expiredValue: number; slowMoving: number } }
export interface RedistTarget { facilityId: string; name: string; type: string; distanceKm: number | null; travelMinutesEstimate: number | null; dailyConsumption: number; currentStock: number; deficitUnits: number; eligible: boolean; ineligibleReason: string | null; recommendedTransfer: number }
export interface RedistPlan { batch: { id: string; name: string; batchNumber: string; quantity: number; daysToExpiry: number; storage: string; facility: string }; targets: RedistTarget[]; note: string }

// ---- suppliers
export interface SupplierMetrics {
  deliveries: number; onTimeRate: number | null; avgDelayDays: number | null; avgLeadTimeDays: number | null; fulfilmentRate: number | null; returnRate: number | null;
  reliability: number | null; grade: "A+" | "A" | "B" | "C" | null; monthlyOnTime: { month: string; onTimeRate: number }[];
}
export interface SupplierItem {
  id: string; code: string; name: string; category: string; tier: string | null; active: boolean; metrics: SupplierMetrics; activeContracts: number;
  contractExpiry: string | null; contractExpiresInDays: number | null; primaryContact: { name: string; email: string | null; phone: string | null } | null;
  assessment: { reliabilityScore: number; complianceScore: number; grade: string; notes: string | null; at: string } | null; assessmentHistory: number[];
}

// ---- header / dashboard / notifications
export interface DashboardSummary {
  totalProducts: number; totalUnits: number; inventoryValue: number; lowStockProducts: number; criticalRisks: number; elevatedRisks: number;
  nearExpiryBatches: number; expiryValueAtRisk: number; pendingPurchaseOrders: { count: number; value: number }; activeAnomalies: number;
  supplierReliability: number | null; unreadNotifications: number; currency: { code: string; locale: string };
}
export interface NotificationItem { id: string; type: string; priority: "HIGH" | "MEDIUM" | "LOW"; title: string; body: string; readAt: string | null; createdAt: string; entityType: string | null }

// ---- copilot
export interface CopilotMeta {
  source?: "gemini" | "database"; figures?: { label: string; value: string }[]; recommendations?: string[]; limitations?: string[];
  references?: { type: string; id: string; label: string }[]; suggestedActions?: { type: string; label: string }[]; explanation?: string; dataPeriod?: string;
}
export interface CopilotMessage {
  id: string; sender: "ai" | "user"; text: string; timestamp: string; type?: "reasoning" | "standard" | "action"; meta?: CopilotMeta; pending?: boolean;
}
