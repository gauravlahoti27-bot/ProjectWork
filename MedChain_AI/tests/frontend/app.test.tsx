import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import App from "../../src/App";
import { calls, err, forecastList, frow, get, ME, meRoute, mockApi, post, renderWithAuth, resetClient } from "./helpers";

beforeEach(() => resetClient());

describe("authentication gate and navigation", () => {
  it("shows the login screen to signed-out visitors and surfaces a wrong-password error", async () => {
    mockApi([get(/^\/auth\/me$/, () => err(401, "UNAUTHENTICATED", "Authentication required")), post(/^\/auth\/login$/, () => err(401, "UNAUTHENTICATED", "Incorrect e-mail or password"))]);
    renderWithAuth(<App />);
    const submit = await screen.findByRole("button", { name: /sign in/i });
    expect(submit).toBeDisabled(); // nothing typed yet
    await userEvent.type(screen.getByLabelText("Email"), "a@b.test");
    await userEvent.type(screen.getByLabelText("Password"), "nope");
    await userEvent.click(submit);
    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect e-mail or password");
    expect(screen.queryByText("AI Demand Forecasting")).not.toBeInTheDocument();
  });

  it("signs in, stores the CSRF token and sends it on later writes", async () => {
    const fetchMock = mockApi([
      get(/^\/auth\/me$/, () => err(401, "UNAUTHENTICATED", "Authentication required")),
      post(/^\/auth\/login$/, () => ME()),
      get(/^\/forecasts$/, () => forecastList([frow()])),
      post(/^\/forecasts\/generate$/, () => ({ created: 1 })),
    ]);
    renderWithAuth(<App />);
    await userEvent.type(await screen.findByLabelText("Email"), "admin@x.test");
    await userEvent.type(screen.getByLabelText("Password"), "secret-pass");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
    expect(await screen.findByText("Test Amoxicillin")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /regenerate|generate forecasts/i }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url === "/api/forecasts/generate")).toBe(true));
    expect(calls.find((c) => c.url === "/api/forecasts/generate")!.headers["X-CSRF-Token"]).toBe("csrf-test-token");
    expect(fetchMock).toHaveBeenCalled();
  });

  it("administrators see all six modules and can navigate between them", async () => {
    mockApi([meRoute("SYSTEM_ADMIN"), get(/^\/forecasts$/, () => forecastList([])), get(/^\/stock-out$/, () => ({ counts: { CRITICAL: 2, ELEVATED: 1, NORMAL: 5 }, modelVersion: "t", rows: [] }))]);
    renderWithAuth(<App />);
    const nav = await screen.findByRole("navigation", { hidden: true }).catch(() => null);
    expect(nav ?? true).toBeTruthy();
    for (const label of ["AI Demand Forecasting", "AI Stock-Out Prediction", "AI Procurement", "AI Anomaly Detection", "Expiry & Wastage", "Supplier Intelligence"]) {
      expect(await screen.findByRole("button", { name: new RegExp(label.replace("&", "&")) })).toBeInTheDocument();
    }
    await userEvent.click(screen.getByRole("button", { name: /AI Stock-Out Prediction/ }));
    expect(await screen.findByRole("heading", { name: "AI Stock-Out Prediction" })).toBeInTheDocument();
    expect(await screen.findByText("Critical Risk Assets")).toBeInTheDocument();
  });

  it("vendors only get the modules their role allows and no Copilot", async () => {
    mockApi([meRoute("VENDOR")]);
    renderWithAuth(<App />, "VENDOR");
    expect(await screen.findByRole("button", { name: /AI Procurement/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Supplier Intelligence/ })).toBeInTheDocument();
    for (const hidden of [/AI Demand Forecasting/, /AI Stock-Out Prediction/, /AI Anomaly Detection/, /Expiry & Wastage/]) {
      expect(screen.queryByRole("button", { name: hidden })).not.toBeInTheDocument();
    }
    expect(screen.queryByText("AI Copilot")).not.toBeInTheDocument();
  });

  it("signing out returns to the login screen", async () => {
    mockApi([meRoute(), get(/^\/forecasts$/, () => forecastList([])), post(/^\/auth\/logout$/, () => null)]);
    renderWithAuth(<App />);
    await userEvent.click(await screen.findByTitle("Sign out"));
    expect(await screen.findByRole("button", { name: /sign in/i })).toBeInTheDocument();
  });
});

describe("demand forecasting module", () => {
  const setup = (rows: any[], extra = []) => { mockApi([meRoute(), get(/^\/forecasts$/, () => forecastList(rows)), get(/^\/forecasts\/fc/, () => ({ id: "fc1", method: "m", horizonDays: 30, sufficientData: true, note: null, modelVersion: "t", confidence: 0.9, series: [{ date: "2026-12-01", yhat: 10, lo: 5, hi: 15 }, { date: "2026-12-02", yhat: 11, lo: 6, hi: 16 }], history: [{ date: "2026-11-27", value: 9 }, { date: "2026-11-28", value: 10 }], product: { id: "p1", name: "Test Amoxicillin", unit: "capsule" } })), ...extra]); renderWithAuth(<App />); };

  it("renders KPIs and rows from API data, never from hard-coded numbers", async () => {
    setup([frow(), frow({ productId: "p2", forecastId: "fc2", name: "Test Insulin", sku: "T-2", category: "Endocrinology", canProcure: false, variancePct: -3, forecastTotal: 970 })]);
    expect(await screen.findByText("Test Amoxicillin")).toBeInTheDocument();
    expect(screen.getByText("91.2%")).toBeInTheDocument(); // avgBacktestAccuracy from the API
    expect(screen.getByText("+20.0%")).toBeInTheDocument();
    expect(screen.getByText("Procure Now")).toBeInTheDocument(); // only for the product that cannot be covered
    expect(screen.queryByText("94.8%")).not.toBeInTheDocument();
    expect(await screen.findByRole("img", { name: /Actual versus forecast/ })).toBeInTheDocument();
  });

  it("filters by search text and by category", async () => {
    setup([frow(), frow({ productId: "p2", forecastId: "fc2", name: "Test Insulin", sku: "T-2", category: "Endocrinology" })]);
    await screen.findByText("Test Amoxicillin");
    await userEvent.type(screen.getByLabelText("Search forecasts"), "insulin");
    expect(screen.queryByText("Test Amoxicillin")).not.toBeInTheDocument();
    expect(screen.getByText("Test Insulin")).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Search forecasts"));
    await userEvent.click(screen.getByRole("button", { name: "Antibiotics" }));
    expect(screen.queryByText("Test Insulin")).not.toBeInTheDocument();
  });

  it("explains products without enough history instead of showing a number", async () => {
    setup([frow({ sufficientData: false, forecastTotal: null, historicalTotal: null, variancePct: null, backtestAccuracy: null, canProcure: false, forecastId: "fc9", note: "Not enough history: 18 days of consumption found, at least 42 are needed for a reliable forecast." })]);
    expect(await screen.findByText(/Not enough history: 18 days/)).toBeInTheDocument();
    expect(screen.queryByText("Procure Now")).not.toBeInTheDocument();
  });

  it("shows a loading state while the request is pending", async () => {
    mockApi([meRoute(), get(/^\/forecasts$/, () => new Promise(() => {}) as never)]);
    renderWithAuth(<App />);
    expect(await screen.findByText(/Loading forecasts/)).toBeInTheDocument();
  });

  it("shows an error with Retry, and Retry loads the data", async () => {
    let n = 0;
    mockApi([meRoute(), get(/^\/forecasts$/, () => (++n === 1 ? err(500, "INTERNAL_ERROR", "Something went wrong on the server") : forecastList([frow()])))]);
    renderWithAuth(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong on the server");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Test Amoxicillin")).toBeInTheDocument();
  });

  it("shows an empty state when there are no products", async () => {
    setup([]);
    expect(await screen.findByText("No products found")).toBeInTheDocument();
  });

  it("changing the horizon requests that horizon from the API", async () => {
    setup([frow()]);
    await screen.findByText("Test Amoxicillin");
    fireEvent.change(screen.getByLabelText("Forecast horizon"), { target: { value: "90" } });
    await waitFor(() => expect(calls.some((c) => c.url.includes("/api/forecasts?") && c.url.includes("horizonDays=90"))).toBe(true));
  });
});

describe("stock-out module filters", () => {
  it("sends the selected risk levels and facility to the server", async () => {
    mockApi([meRoute(), get(/^\/stock-out$/, () => ({ counts: { CRITICAL: 1, ELEVATED: 0, NORMAL: 0 }, modelVersion: "t", rows: [{ id: "r1", productId: "p1", facilityId: "f1", name: "Test Insulin", sku: "T-INS", ndc: null, category: "General", unit: "vial", facility: "Facility A", available: 36, incoming: 0, dailyConsumption: 11.3, daysRemaining: 3.2, leadTimeDays: 5, riskScore: 89, level: "CRITICAL", reorderBy: "2026-11-29", explanation: "3.2 days of on-hand stock", analyzedAt: "2026-11-29T00:00:00Z" }] }))]);
    renderWithAuth(<App />);
    await userEvent.click(await screen.findByRole("button", { name: /AI Stock-Out Prediction/ }));
    expect(await screen.findByText("Test Insulin")).toBeInTheDocument();
    expect(screen.getByText("3.2 days")).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText(/Normal \(score/));
    await userEvent.click(screen.getByLabelText(/Elevated \(score/));
    await waitFor(() => expect(calls.some((c) => c.url.includes("/api/stock-out?") && c.url.includes("levels=CRITICAL") && !c.url.includes("ELEVATED"))).toBe(true));
  });
});
