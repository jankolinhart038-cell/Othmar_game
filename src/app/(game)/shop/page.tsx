"use client";

import { useEffect, useState } from "react";

type Offer = { id: string; slot: number; templateId: string; rarity: string; itemLevel: number; buyPrice: number };
type Merchant = {
  id: string;
  name: string;
  description: string;
  category: string;
  offers: Offer[];
  rerollCount: number;
  rerollCost: number;
  ashSeals: number;
  cycleEnd: string;
};

export default function ShopPage() {
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState("");

  async function load() {
    const r = await fetch("/api/items/merchants", { cache: "no-store" });
    const b = await r.json();
    if (r.ok) setMerchants(b.merchants);
    else setError(b.message ?? "Merchants could not be loaded.");
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load().finally(() => setLoading(false));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function purchase(merchantId: string, offerId: string) {
    setPending(offerId);
    const r = await fetch("/api/items/merchants", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "purchase", merchantId, offerId, operationId: crypto.randomUUID() }),
    });
    const b = await r.json();
    if (r.ok) await load();
    else setError(b.message ?? "Purchase failed.");
    setPending("");
  }

  async function reroll(merchantId: string) {
    setPending(merchantId);
    const r = await fetch("/api/items/merchants", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reroll", merchantId, operationId: crypto.randomUUID() }),
    });
    const b = await r.json();
    if (r.ok) await load();
    else setError(b.message ?? "Reroll failed.");
    setPending("");
  }

  return (
    <>
      <h1>NPC Merchants</h1>
      {loading && <p>Loading merchants...</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {merchants.map((merchant) => (
        <section className="panel" key={merchant.id}>
          <p className="eyebrow">{merchant.category}</p>
          <h2>{merchant.name}</h2>
          <p>{merchant.description}</p>
          <p>Automatic rotation ends {new Date(merchant.cycleEnd).toLocaleString()}</p>
          <p>Ash Seals: {merchant.ashSeals} · Reroll cost: {merchant.rerollCost}</p>
          <button type="button" disabled={pending === merchant.id} onClick={() => reroll(merchant.id)}>
            Reroll all 8 offers
          </button>
          <div className="shop-grid">
            {merchant.offers.map((offer) => (
              <article className="panel shop-item" key={offer.id}>
                <h3>{offer.templateId}</h3>
                <p>Level {offer.itemLevel} · {offer.rarity}</p>
                <p>Buy for {offer.buyPrice} gold</p>
                <button type="button" disabled={pending === offer.id} onClick={() => purchase(merchant.id, offer.id)}>
                  Purchase
                </button>
              </article>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
