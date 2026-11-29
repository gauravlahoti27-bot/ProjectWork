import React, { useMemo, useState } from "react";
import { useAuth } from "../../hooks/useAuth";
import { useFormat } from "../../hooks/useFormat";
import { useQuery } from "../../hooks/useQuery";
import { api, qs } from "../../services/api";
import type { PoDraft, PurchaseOrder, Recommendation } from "../../types";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "../shared/Feedback";

interface ProcurementViewProps {
  onReviewDraft: (draft: PoDraft) => void;
  onOpenOrder: (order: PurchaseOrder) => void;
  onNotify: (message: string) => void;
  refreshKey: number;
  onChanged: () => void;
}

type Tab = "draft" | "pending_approval" | "in_transit";
interface Card {
  id: string; tab: Tab; skuId: string; name: string; category: string; badge: string; badgeColor: "error" | "secondary" | "primary";
  suggestedQty: string; estCost: string; triggerDate: string; burnRate: string; burnTrend: "up" | "flat" | "down";
  supplierName: string; supplierInitials: string; supplierSLA: string; supplierScore: string; rec?: Recommendation; po?: PurchaseOrder;
}

const initials = (s: string) => s.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "SP";

export const ProcurementView: React.FC<ProcurementViewProps> = ({ onReviewDraft, onOpenOrder, onNotify, refreshKey, onChanged }) => {
  const { facilityId, can, user } = useAuth();
  const f = useFormat();
  const isVendor = user?.role === "VENDOR";
  const [activeFilter, setActiveFilter] = useState<Tab>(isVendor ? "in_transit" : "draft");
  const [selectedCategory, setSelectedCategory] = useState("All Categories");
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmBulk, setConfirmBulk] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const recs = useQuery(() => api.get<Recommendation[]>(`/procurement/recommendations${qs({ facilityId })}`), [facilityId, refreshKey], !isVendor && can("analytics:run"));
  const pos = useQuery(() => api.get<PurchaseOrder[]>(`/purchase-orders${qs({ facilityId })}`), [facilityId, refreshKey]);

  const cards = useMemo<Card[]>(() => {
    const out: Card[] = [];
    for (const r of recs.data ?? []) {
      const s = r.recommendedSupplier;
      out.push({
        id: `rec-${r.key}`, tab: "draft", skuId: r.sku, name: `${r.name} · ${r.facility}`, category: r.category,
        badge: r.level === "CRITICAL" ? "Critical Risk" : "Optimal Reorder", badgeColor: r.level === "CRITICAL" ? "error" : "secondary",
        suggestedQty: `${f.num(r.suggestedQty)} ${r.unit}`, estCost: f.money(r.estCost), triggerDate: r.triggerDate === "Immediate" || !r.triggerDate ? "Immediate" : f.date(r.triggerDate),
        burnRate: `${f.num(r.burnRate, 1)}/day`, burnTrend: r.burnTrend,
        supplierName: s?.name ?? "No supplier history", supplierInitials: s ? initials(s.name) : "?",
        supplierSLA: s?.metrics.onTimeRate != null ? `${s.metrics.onTimeRate}% on time` : "Choose a supplier", supplierScore: s?.metrics.grade ?? "n/a", rec: r,
      });
    }
    for (const p of pos.data ?? []) {
      const tab: Tab | null = p.status === "DRAFT" ? "draft" : p.status === "PENDING_APPROVAL" ? "pending_approval" : p.status === "APPROVED" || p.status === "PARTIALLY_RECEIVED" ? "in_transit" : null;
      if (!tab) continue;
      const units = p.items.reduce((s, i) => s + i.quantity, 0);
      out.push({
        id: `po-${p.id}`, tab, skuId: p.number, name: p.items.map((i) => i.name).join(", "), category: "Purchase order",
        badge: p.status === "PARTIALLY_RECEIVED" ? "Partially received" : p.status === "DRAFT" ? "Draft" : p.status === "PENDING_APPROVAL" ? "Awaiting approval" : "Approved",
        badgeColor: p.status === "DRAFT" ? "primary" : "secondary", suggestedQty: f.num(units), estCost: f.money(p.totalCost), triggerDate: f.date(p.expectedDate ?? p.createdAt),
        burnRate: p.facility.name, burnTrend: "flat", supplierName: p.supplier.name, supplierInitials: initials(p.supplier.name), supplierSLA: p.expectedDate ? `Due ${f.date(p.expectedDate)}` : "No due date", supplierScore: p.status.replace("_", " ").toLowerCase(), po: p,
      });
    }
    return out;
  }, [recs.data, pos.data, f]);

  const categories = ["All Categories", ...Array.from(new Set(cards.map((c) => c.category))).sort()];
  const filterTabs = (isVendor ? [] : [{ id: "draft", label: "Draft Recommendations" }]).concat([{ id: "pending_approval", label: "Pending Approval" }, { id: "in_transit", label: "In Transit" }] as never[]) as { id: Tab; label: string }[];
  const count = (t: Tab) => cards.filter((c) => c.tab === t).length;
  const displayed = cards.filter((c) =>
    c.tab === activeFilter && (selectedCategory === "All Categories" || c.category === selectedCategory) &&
    (c.name.toLowerCase().includes(searchQuery.toLowerCase()) || c.skuId.toLowerCase().includes(searchQuery.toLowerCase()) || c.supplierName.toLowerCase().includes(searchQuery.toLowerCase())));

  const pendingOrders = (pos.data ?? []).filter((p) => p.status === "PENDING_APPROVAL");
  const pendingValue = pendingOrders.reduce((s, p) => s + p.totalCost, 0);
  const urgent = (recs.data ?? []).filter((r) => r.level === "CRITICAL");

  const toDraft = (r: Recommendation): PoDraft => ({
    productId: r.productId, facilityId: r.facilityId, facility: r.facility, sku: r.sku, name: r.name, unit: r.unit, quantity: r.suggestedQty, unitCost: r.unitCost,
    suppliers: r.suppliers, source: "recommendation", reasoning: r.reasoning, level: r.level,
  });

  const createAndSubmit = async (r: Recommendation) => {
    const s = r.recommendedSupplier;
    if (!s) throw new Error(`${r.name}: no supplier has delivered this product before. Open Review PO and choose one.`);
    const po = await api.post<PurchaseOrder>("/purchase-orders", { facilityId: r.facilityId, supplierId: s.id, source: "recommendation", items: [{ productId: r.productId, quantity: r.suggestedQty }] });
    await api.patch(`/purchase-orders/${po.id}/status`, { action: "submit" });
    return po.number;
  };

  const quick = async (c: Card) => {
    setBusyId(c.id);
    try {
      if (c.rec) {
        if (!c.rec.recommendedSupplier) { onReviewDraft(toDraft(c.rec)); return; }
        onNotify(`${await createAndSubmit(c.rec)} submitted for approval for ${c.rec.name}.`);
      } else if (c.po) {
        const p = c.po;
        if (p.status === "DRAFT") { await api.patch(`/purchase-orders/${p.id}/status`, { action: "submit" }); onNotify(`${p.number} submitted for approval.`); }
        else if (p.status === "PENDING_APPROVAL") { await api.patch(`/purchase-orders/${p.id}/status`, { action: "approve" }); onNotify(`${p.number} approved.`); }
        else { onOpenOrder(p); return; }
      }
      onChanged();
    } catch (e) { onNotify(e instanceof Error ? e.message : "Action failed"); } finally { setBusyId(null); }
  };

  const bulk = async () => {
    if (!confirmBulk) { setConfirmBulk(true); setTimeout(() => setConfirmBulk(false), 6000); return; }
    setConfirmBulk(false);
    let ok = 0; const skipped: string[] = [];
    for (const r of urgent) { try { await createAndSubmit(r); ok++; } catch { skipped.push(r.name); } }
    onNotify(`${ok} purchase order(s) submitted for approval.${skipped.length ? ` Skipped (no supplier history or error): ${skipped.join(", ")}.` : ""}`);
    onChanged();
  };

  const quickLabel = (c: Card) => c.rec ? (c.rec.recommendedSupplier ? "Submit for Approval" : "Choose Supplier") : c.po?.status === "DRAFT" ? "Submit for Approval" : c.po?.status === "PENDING_APPROVAL" ? (can("procurement:approve") ? "Approve" : "Awaiting Approval") : "Receive Goods";
  const quickEnabled = (c: Card) => c.rec ? can("procurement:create") : c.po?.status === "DRAFT" ? can("procurement:create") : c.po?.status === "PENDING_APPROVAL" ? can("procurement:approve") : can("procurement:receive");

  return (
    <div id="procurement-view" className="space-y-6">
      {/* View Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#c4c6cf] pb-4">
        <div>
          <h1 className="font-serif-title font-bold text-[28px] text-[#000a1e] tracking-tight">AI Procurement Recommendations</h1>
          <p className="text-[14px] text-[#44474e] mt-0.5">Replenishment recommendations, supplier matching and the purchase order approval workflow.</p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-lg border border-[#c4c6cf] text-xs">
            <span className="text-[#74777f]">Awaiting approval:</span>
            <span className="font-bold text-[#000a1e]">{pendingOrders.length} ({f.money(pendingValue)})</span>
          </div>
          {!isVendor && (
            <div className="flex items-center gap-2 bg-[#ffdad6] text-[#93000a] px-3 py-1.5 rounded-lg text-xs font-bold">
              <span className="material-symbols-outlined text-[16px]">emergency</span>
              <span>{urgent.length} Urgent Restock{urgent.length === 1 ? "" : "s"}</span>
            </div>
          )}
          {!isVendor && can("procurement:create") && (
            <button
              id="procurement-approve-all-btn"
              onClick={bulk}
              disabled={urgent.length === 0}
              title="Creates one purchase order per urgent recommendation and submits it for approval. Nothing is approved automatically."
              className="flex items-center gap-1.5 bg-[#000a1e] hover:bg-[#002147] disabled:opacity-50 text-white px-4 py-2 rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95"
            >
              <span className="material-symbols-outlined text-[16px]">{confirmBulk ? "help" : "send"}</span>
              <span>{confirmBulk ? `Confirm: submit ${urgent.length} order(s)` : "Submit Urgent for Approval"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Tabs & Search Row */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-2 bg-[#eceef1] p-1 rounded-xl border border-[#c4c6cf] shrink-0">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveFilter(tab.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${activeFilter === tab.id ? "bg-white text-[#000a1e] shadow-xs" : "text-[#44474e] hover:text-[#191c1e]"}`}
            >
              <span>{tab.label}</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${activeFilter === tab.id ? "bg-[#000a1e] text-white" : "bg-[#c4c6cf]/60 text-[#191c1e]"}`}>{count(tab.id)}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <select value={selectedCategory} aria-label="Category" onChange={(e) => setSelectedCategory(e.target.value)} className="px-3 py-1.5 text-xs bg-white border border-[#c4c6cf] rounded-lg text-[#191c1e] font-medium">
            {categories.map((c) => <option key={c}>{c}</option>)}
          </select>
          <div className="relative">
            <input type="text" placeholder="Search SKU or supplier..." aria-label="Search procurement" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="pl-8 pr-3 py-1.5 text-xs bg-white border border-[#c4c6cf] rounded-lg w-52 focus:outline-none focus:ring-1 focus:ring-[#000a1e]" />
            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[16px] text-[#74777f]">search</span>
          </div>
        </div>
      </div>

      {(recs.loading && !recs.data) || (pos.loading && !pos.data) ? <LoadingBlock label="Loading procurement queue…" /> : recs.error || pos.error ? <ErrorBlock message={(recs.error ?? pos.error)!} onRetry={() => { recs.reload(); pos.reload(); }} /> : displayed.length === 0 ? (
        <EmptyBlock icon="shopping_cart_checkout" title={activeFilter === "draft" ? "Nothing needs replenishing right now" : "No orders in this stage"} hint={activeFilter === "draft" ? "Recommendations appear when stock cover falls inside the supplier lead time or below the reorder level." : undefined} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {displayed.map((item) => (
            <div key={item.id} className="bg-white rounded-xl border border-[#c4c6cf] p-5 shadow-xs flex flex-col justify-between hover:shadow-md transition-all group">
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-[11px] font-mono text-[#74777f] font-semibold tracking-wider">{item.rec ? "SKU" : "PO"}: {item.skuId}</span>
                  {item.badgeColor === "error" && (
                    <span className="bg-[#ffdad6] text-[#93000a] text-[10px] font-bold px-2 py-0.5 rounded-full uppercase flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-[#ba1a1a]"></span>{item.badge}</span>
                  )}
                  {item.badgeColor === "secondary" && <span className="bg-[#90efef]/40 text-[#006e6e] text-[10px] font-bold px-2 py-0.5 rounded-full uppercase">{item.badge}</span>}
                  {item.badgeColor === "primary" && <span className="bg-[#aec7f6]/30 text-[#002147] text-[10px] font-bold px-2 py-0.5 rounded-full uppercase">{item.badge}</span>}
                </div>
                <h2 className="font-serif-title font-bold text-[17px] text-[#000a1e] group-hover:text-[#002147] transition-colors leading-snug">{item.name}</h2>

                <div className="grid grid-cols-2 gap-3 my-4 p-3 bg-[#f7f9fc] rounded-lg border border-[#eceef1] text-xs">
                  <div><span className="text-[11px] text-[#74777f]">{item.rec ? "Suggested Qty" : "Total Units"}</span><div className="font-bold text-[#000a1e] font-mono text-sm">{item.suggestedQty}</div></div>
                  <div><span className="text-[11px] text-[#74777f]">Est. Cost</span><div className="font-bold text-[#000a1e] font-mono text-sm">{item.estCost}</div></div>
                  <div>
                    <span className="text-[11px] text-[#74777f]">{item.rec ? "Trigger Date" : "Due / Created"}</span>
                    <div className={`font-semibold font-mono text-xs ${item.triggerDate === "Immediate" ? "text-[#ba1a1a] font-bold" : "text-[#191c1e]"}`}>{item.triggerDate}</div>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#74777f]">{item.rec ? "Burn Rate" : "Facility"}</span>
                    <div className="font-semibold text-[#191c1e] font-mono text-xs flex items-center gap-0.5">
                      <span>{item.burnRate}</span>
                      {item.burnTrend === "up" && <span className="material-symbols-outlined text-[14px] text-[#ba1a1a]">trending_up</span>}
                      {item.burnTrend === "down" && <span className="material-symbols-outlined text-[14px] text-[#006e6e]">trending_down</span>}
                    </div>
                  </div>
                </div>
                {item.rec && <p className="text-[10px] text-[#74777f] leading-snug mb-3">{item.rec.reasoning}</p>}

                <div className="pt-2 border-t border-[#eceef1] flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-[#002147] text-white flex items-center justify-center font-bold text-xs font-mono">{item.supplierInitials}</div>
                    <div>
                      <span className="text-xs font-bold text-[#191c1e] block">{item.supplierName}</span>
                      <span className="text-[10px] text-[#006e6e] font-semibold">{item.supplierSLA}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 text-[11px] font-bold text-[#000a1e] bg-[#f2f4f7] px-2 py-0.5 rounded" title={item.rec ? "Calculated supplier grade" : "Order status"}>
                    <span className="material-symbols-outlined text-[14px] text-[#006e6e]">verified</span>
                    <span>{item.supplierScore}</span>
                  </div>
                </div>
              </div>

              <div className="mt-5 pt-3 border-t border-[#eceef1] flex items-center gap-2">
                <button onClick={() => (item.rec ? onReviewDraft(toDraft(item.rec)) : onOpenOrder(item.po!))} className="flex-1 bg-white hover:bg-[#f2f4f7] text-[#000a1e] border border-[#74777f] py-2 rounded-lg text-xs font-bold transition-all shadow-xs">
                  {item.rec ? "Review PO" : "View PO"}
                </button>
                {quickEnabled(item) && (
                  <button onClick={() => quick(item)} disabled={busyId === item.id} className="flex-1 bg-[#000a1e] hover:bg-[#002147] disabled:opacity-60 text-white py-2 rounded-lg text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1">
                    <span className={`material-symbols-outlined text-[14px] ${busyId === item.id ? "animate-spin" : ""}`}>{busyId === item.id ? "sync" : "check"}</span>
                    <span>{quickLabel(item)}</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
