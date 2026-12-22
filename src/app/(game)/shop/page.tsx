"use client";

import { useEffect, useState } from "react";

type ShopItem = { id: string; name: string; description: string; category: string; type: string; baseBuyPrice: number; baseSellPrice: number };

export default function ShopPage() {
  const [shop, setShop] = useState<ShopItem[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/items/shop", { cache: "no-store" });
        const body = await response.json();
        if (response.ok) setShop(body.shop);
        else setError(body.message ?? "Shop could not be loaded.");
      } catch {
        setError("Could not connect to the shop.");
      } finally {
        setLoading(false);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function buy(templateId: string) {
    setError("");
    const response = await fetch("/api/items/shop", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templateId }),
    });
    const body = await response.json();
    if (!response.ok) setError(body.message ?? "Purchase failed.");
  }

  return (
    <>
      <h1>NPC Shop</h1>
      {loading && <p>Loading shop...</p>}
      <div className="shop-grid">
        {shop.map((item) => (
          <article className="panel shop-item" key={item.id}>
            <p className="eyebrow">{item.category}</p>
            <h2>{item.name}</h2>
            <p>{item.description}</p>
            <p>Buy {item.baseBuyPrice} · Sell {item.baseSellPrice}</p>
            <button className="button-primary" type="button" onClick={() => buy(item.id)}>Buy</button>
          </article>
        ))}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </>
  );
}
