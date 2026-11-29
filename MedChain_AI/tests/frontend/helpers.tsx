import { render } from "@testing-library/react";
import React from "react";
import { vi } from "vitest";
import { AuthProvider } from "../../src/hooks/useAuth";
import { setCsrfToken } from "../../src/services/api";

type Handler = (body: any, url: URL) => unknown | { __status: number; error: { code: string; message: string } };
export interface Route { method: string; path: RegExp; handler: Handler }
export const calls: { method: string; url: string; body: any; headers: Record<string, string> }[] = [];

export const ME = (role = "SYSTEM_ADMIN", extra: Record<string, unknown> = {}) => ({
  csrfToken: "csrf-test-token",
  config: { currency: { code: "INR", locale: "en-IN" }, aiAvailable: false },
  user: { id: "u1", name: "Test User", email: "t@example.test", role, supplier: role === "VENDOR" ? { id: "s1", name: "Vendor Co" } : null, facilities: [{ id: "f1", code: "FA", name: "Facility A" }, { id: "f2", code: "FB", name: "Facility B" }], ...extra },
});

/** Install a fetch mock that answers /api requests from a route table (unknown routes return empty data). */
export function mockApi(routes: Route[] = []) {
  calls.length = 0;
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), "http://localhost");
    const method = (init.method ?? "GET").toUpperCase();
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url: url.pathname + url.search, body, headers: (init.headers ?? {}) as Record<string, string> });
    const path = url.pathname.replace(/^\/api/, "");
    const route = routes.find((r) => r.method === method && r.path.test(path));
    const defaults: Record<string, unknown> = {
      "/notifications": { unread: 0, items: [] },
      "/dashboard/summary": { totalProducts: 0, totalUnits: 0, inventoryValue: 0, lowStockProducts: 0, criticalRisks: 0, elevatedRisks: 0, nearExpiryBatches: 0, expiryValueAtRisk: 0, pendingPurchaseOrders: { count: 0, value: 0 }, activeAnomalies: 0, supplierReliability: null, unreadNotifications: 0, currency: { code: "INR", locale: "en-IN" } },
    };
    const detailStub = { id: "fc", method: "m", horizonDays: 30, sufficientData: true, note: null, modelVersion: "t", confidence: 0.9, series: [], history: [], product: { id: "p", name: "P", unit: "u" } };
    const out: any = route ? await route.handler(body, url) : method === "GET" && path in defaults ? defaults[path] : method === "GET" && /^\/forecasts\/.+/.test(path) ? detailStub : [];
    if (out && out.__status) return new Response(JSON.stringify({ success: false, error: out.error }), { status: out.__status });
    return new Response(JSON.stringify({ success: true, data: out }), { status: 200, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

export const get = (path: RegExp, handler: Handler): Route => ({ method: "GET", path, handler });
export const post = (path: RegExp, handler: Handler): Route => ({ method: "POST", path, handler });
export const err = (status: number, code: string, message: string) => ({ __status: status, error: { code, message } });

export function renderWithAuth(ui: React.ReactElement, role = "SYSTEM_ADMIN") {
  mockMeRoute.role = role;
  return render(<AuthProvider>{ui}</AuthProvider>);
}
export const mockMeRoute = { role: "SYSTEM_ADMIN" };
export const meRoute = (role = "SYSTEM_ADMIN"): Route => get(/^\/auth\/me$/, () => ME(role));
export const resetClient = () => setCsrfToken("");

export const forecastList = (rows: any[]) => ({
  horizonDays: 30, minHistoryDays: 42, modelVersion: "t",
  rows,
  summary: { products: rows.length, forecastable: rows.filter((r) => r.sufficientData).length, avgBacktestAccuracy: 91.2, projectedDemandValue: 250000, peakDay: { date: "2026-12-05", value: 9000 }, rising: 1 },
});
export const frow = (over: Record<string, unknown> = {}) => ({
  productId: "p1", forecastId: "fc1", sku: "T-1", name: "Test Amoxicillin", category: "Antibiotics", unit: "capsule", unitCost: 7, generatedAt: "2026-11-29T00:00:00Z",
  sufficientData: true, note: null, method: "holt-winters-weekly", historyDays: 100, historicalTotal: 1000, forecastTotal: 1200, variancePct: 20, backtestAccuracy: 0.92,
  availableIncludingIncoming: 500, shortfall: 700, canProcure: true, ...over,
});
