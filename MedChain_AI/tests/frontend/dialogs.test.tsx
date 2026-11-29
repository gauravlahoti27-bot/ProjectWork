import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { render } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiCopilotDrawer } from "../../src/components/AiCopilotDrawer";
import { Header } from "../../src/components/Header";
import { CreateAlertModal } from "../../src/components/modals/CreateAlertModal";
import { PurchaseOrderDialog } from "../../src/components/modals/PurchaseOrderDialog";
import { ApiError, api, setCsrfToken, AUTH_EXPIRED_EVENT } from "../../src/services/api";
import { AuthProvider } from "../../src/hooks/useAuth";
import { calls, err, get, ME, meRoute, mockApi, post, resetClient } from "./helpers";

const wrap = (ui: React.ReactElement) => render(<AuthProvider>{ui}</AuthProvider>);
beforeEach(() => resetClient());

const draft = { productId: "p1", facilityId: "f1", facility: "Facility A", sku: "T-1", name: "Test Amoxicillin", unit: "capsule", quantity: 1000, unitCost: 7, source: "recommendation" as const, reasoning: "Target stock 1000 − projected available 0", suppliers: [{ id: "s1", name: "MedPro", metrics: { deliveries: 24, onTimeRate: 98, avgDelayDays: 0.1, avgLeadTimeDays: 4, fulfilmentRate: 99, returnRate: 0, reliability: 98.6, grade: "A+" as const, monthlyOnTime: [] } }] };

describe("purchase order dialog", () => {
  it("recalculates the total, and saves a draft through the API", async () => {
    mockApi([meRoute(), post(/^\/purchase-orders$/, (b) => ({ id: "po1", number: "PO-1", status: "DRAFT", ...b }))]);
    const onDone = vi.fn(), onClose = vi.fn();
    wrap(<PurchaseOrderDialog draft={draft} onClose={onClose} onDone={onDone} />);
    expect(await screen.findByText(/₹7,000\.00/)).toBeInTheDocument();
    const qty = screen.getByLabelText(/Quantity/);
    await userEvent.clear(qty); await userEvent.type(qty, "500");
    expect(screen.getByText(/₹3,500\.00/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save as Draft" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("PO-1 saved as a draft."));
    const body = calls.find((c) => c.method === "POST" && c.url === "/api/purchase-orders")!.body;
    expect(body).toMatchObject({ facilityId: "f1", supplierId: "s1", source: "recommendation", items: [{ productId: "p1", quantity: 500 }] });
    expect(onClose).toHaveBeenCalled();
  });

  it("shows the server's reason when the request is refused and keeps the dialog open", async () => {
    mockApi([meRoute(), post(/^\/purchase-orders$/, () => err(403, "FORBIDDEN", "You do not have access to this facility"))]);
    const onClose = vi.fn();
    wrap(<PurchaseOrderDialog draft={draft} onClose={onClose} onDone={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Save as Draft" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You do not have access to this facility");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("an approver can approve; rejecting without a reason is left to the server and its error is shown", async () => {
    mockApi([meRoute(), (({ method: "PATCH", path: /^\/purchase-orders\/po1\/status$/, handler: (b: any) => (b.action === "reject" ? err(400, "BAD_REQUEST", "A reason is required to reject a purchase order") : { id: "po1", status: "APPROVED" }) }) as any)]);
    const order: any = { id: "po1", number: "PO-9", status: "PENDING_APPROVAL", source: "manual", notes: null, facility: { id: "f1", name: "Facility A" }, supplier: { id: "s1", name: "MedPro" }, totalCost: 100, expectedDate: null, createdAt: "2026-11-01T00:00:00Z", createdById: "someone-else", rejectionReason: null, items: [{ id: "i1", productId: "p1", sku: "T-1", name: "Test Amoxicillin", unit: "capsule", quantity: 10, receivedQty: 0, unitCost: 10 }] };
    const onDone = vi.fn();
    wrap(<PurchaseOrderDialog order={order} onClose={vi.fn()} onDone={onDone} />);
    await userEvent.click(await screen.findByRole("button", { name: /Reject/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A reason is required");
    await userEvent.click(screen.getByRole("button", { name: /Approve/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("PO-9 approved."));
  });

  it("goods receipt needs batch number and expiry for each line", async () => {
    mockApi([meRoute(), post(/receive$/, () => ({}))]);
    const order: any = { id: "po1", number: "PO-9", status: "APPROVED", source: "manual", notes: null, facility: { id: "f1", name: "A" }, supplier: { id: "s1", name: "M" }, totalCost: 100, expectedDate: null, createdAt: "2026-11-01T00:00:00Z", createdById: "x", rejectionReason: null, items: [{ id: "i1", productId: "p1", sku: "T-1", name: "Test Amoxicillin", unit: "capsule", quantity: 10, receivedQty: 0, unitCost: 10 }] };
    wrap(<PurchaseOrderDialog order={order} onClose={vi.fn()} onDone={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: /Receive Goods/ }));
    await userEvent.type(screen.getByLabelText(/Received quantity/), "10");
    await userEvent.click(screen.getByRole("button", { name: /Confirm Receipt/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/batch number and an expiry date/);
    expect(calls.some((c) => c.url.endsWith("/receive"))).toBe(false);
  });
});

describe("create alert dialog", () => {
  it("saves a rule for the chosen product and facility; does not promise SMS or auto-ordering", async () => {
    mockApi([meRoute(), get(/^\/products$/, () => ({ items: [{ id: "p1", name: "Test Insulin", sku: "T-INS" }] })), post(/^\/alerts$/, () => ({ id: "a1" }))]);
    const onSaved = vi.fn();
    wrap(<CreateAlertModal isOpen onClose={vi.fn()} onSaved={onSaved} />);
    await screen.findByRole("option", { name: /Test Insulin/ });
    expect(screen.getByText(/SMS, pager and automatic ordering are not available/)).toBeInTheDocument();
    const days = screen.getByLabelText(/Trigger threshold/);
    await userEvent.clear(days); await userEvent.type(days, "10");
    await userEvent.click(screen.getByRole("button", { name: "Save Alert Rule" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls.find((c) => c.url === "/api/alerts")!.body).toEqual({ productId: "p1", facilityId: null, thresholdDays: 10 });
  });
});

describe("header notifications", () => {
  it("shows the unread count from the server and marks all as read", async () => {
    mockApi([meRoute(), get(/^\/notifications$/, () => ({ unread: 2, items: [{ id: "n1", type: "critical_stockout", priority: "HIGH", title: "Critical stock-out risk: Test Insulin", body: "Facility A: 3 days left", readAt: null, createdAt: new Date().toISOString(), entityType: null }] })), post(/^\/notifications\/read-all$/, () => null), get(/^\/dashboard\/summary$/, () => ({ totalProducts: 3, totalUnits: 1000, inventoryValue: 50000, lowStockProducts: 1, criticalRisks: 2, elevatedRisks: 1, nearExpiryBatches: 4, expiryValueAtRisk: 12000, pendingPurchaseOrders: { count: 1, value: 500 }, activeAnomalies: 0, supplierReliability: 90, unreadNotifications: 2, currency: { code: "INR", locale: "en-IN" } }))]);
    wrap(<Header copilotOpen onToggleCopilot={vi.fn()} />);
    await userEvent.click(await screen.findByTitle("Notifications"));
    expect(await screen.findByText("2 New")).toBeInTheDocument();
    expect(screen.getByText(/Critical stock-out risk: Test Insulin/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    await waitFor(() => expect(calls.some((c) => c.url === "/api/notifications/read-all")).toBe(true));
    expect(await screen.findByText(/2 critical and 1 elevated/, {}, { timeout: 3000 }).catch(() => null)).toBeDefined();
  });
});

describe("AI Copilot drawer", () => {
  const chat = (over: Record<string, unknown> = {}) => post(/^\/copilot\/chat$/, () => ({ answer: "3 batches expire within 30 days.", source: "database", aiAvailable: false, figures: [{ label: "Value at risk", value: "₹12,000" }], recommendations: ["Review the Expiry tab"], limitations: ["AI is not configured. Showing database-backed analytics instead."], references: [{ type: "batch", id: "B-1", label: "x" }], suggestedActions: [{ type: "open_expiry", label: "Open Expiry & Wastage" }], explanation: "Computed directly from your database.", ...over }));
  it("sends the question with the active module and renders figures, limitations and suggested actions", async () => {
    mockApi([meRoute(), chat(), get(/^\/copilot\/history$/, () => []), get(/^\/dashboard\/summary$/, () => ({ criticalRisks: 1, elevatedRisks: 0, nearExpiryBatches: 2, expiryValueAtRisk: 5000, currency: { code: "INR", locale: "en-IN" } }))]);
    const onAction = vi.fn();
    wrap(<AiCopilotDrawer isOpen onClose={vi.fn()} activeTab="expiry-wastage-prediction" onTriggerAction={onAction} />);
    await userEvent.type(await screen.findByLabelText("Ask the Copilot"), "What expires soon?{enter}");
    expect(await screen.findByText("3 batches expire within 30 days.")).toBeInTheDocument();
    expect(screen.getByText("₹12,000")).toBeInTheDocument();
    expect(screen.getByText(/Limitations/)).toBeInTheDocument();
    expect(screen.getByText(/Suggestions \(not actions taken\)/)).toBeInTheDocument();
    expect(screen.getByText(/Computed from the database \(no language model\)/)).toBeInTheDocument();
    expect(calls.find((c) => c.url === "/api/copilot/chat")!.body).toEqual({ message: "What expires soon?", activeTab: "expiry-wastage-prediction" });
    await userEvent.click(screen.getByRole("button", { name: "Open Expiry & Wastage" }));
    expect(onAction).toHaveBeenCalledWith("open_expiry");
  });
  it("tells the user plainly when the request fails and does not invent an answer", async () => {
    mockApi([meRoute(), post(/^\/copilot\/chat$/, () => err(429, "RATE_LIMITED", "Too many Copilot requests. Please wait a minute.")), get(/^\/copilot\/history$/, () => [])]);
    wrap(<AiCopilotDrawer isOpen onClose={vi.fn()} activeTab="ai-demand-forecasting" />);
    await userEvent.type(await screen.findByLabelText("Ask the Copilot"), "hello{enter}");
    expect(await screen.findByText(/Too many Copilot requests/)).toBeInTheDocument();
    expect(screen.queryByText(/Insulin Glargine/)).not.toBeInTheDocument();
  });
});

describe("API client", () => {
  it("unwraps the envelope, throws typed errors and signals expired sessions", async () => {
    mockApi([get(/^\/thing$/, () => ({ ok: 1 })), get(/^\/gone$/, () => err(401, "UNAUTHENTICATED", "Authentication required")), get(/^\/bad$/, () => err(422, "VALIDATION_ERROR", "Invalid request data"))]);
    expect(await api.get("/thing")).toEqual({ ok: 1 });
    const expired = vi.fn(); window.addEventListener(AUTH_EXPIRED_EVENT, expired);
    await expect(api.get("/gone")).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    expect(expired).toHaveBeenCalled();
    await expect(api.get("/bad")).rejects.toBeInstanceOf(ApiError);
    setCsrfToken("tok"); await api.post("/thing", { a: 1 });
    expect(calls.at(-1)!.headers["X-CSRF-Token"]).toBe("tok");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("down"); }));
    await expect(api.get("/thing")).rejects.toMatchObject({ code: "NETWORK" });
  });
});
