"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ItemArtwork } from "@/components/items/item-artwork";
import { ItemHoverCard } from "@/components/items/item-hover-card";

type ShopItem = { id: string; name: string; description: string; category: string; type: string; baseBuyPrice: number; baseSellPrice: number };

export default function ShopPage() {
  const router = useRouter();
  const [shop, setShop] = useState<ShopItem[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [success, setSuccess] = useState("");
  const [pendingTemplateId, setPendingTemplateId] = useState("");
  const operationIds = useRef(new Map<string, string>());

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
    if (pendingTemplateId) return;
    setPendingTemplateId(templateId);
    setError("");
    setSuccess("");
    const storageKey = `othmar.pending.purchase.${templateId}`;
    let operationId = operationIds.current.get(templateId);
    if (!operationId) {
      try { operationId = window.sessionStorage.getItem(storageKey) ?? undefined; } catch {}
    }
    if (!operationId) {
      operationId = crypto.randomUUID();
      operationIds.current.set(templateId, operationId);
      try { window.sessionStorage.setItem(storageKey, operationId); } catch {}
    }
    try {
      const response = await fetch("/api/items/shop", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId, operationId }),
      });
      const body = await response.json();
      if (response.ok) {
        operationIds.current.delete(templateId);
        try { window.sessionStorage.removeItem(storageKey); } catch {}
        setSuccess("Purchase confirmed.");
        router.refresh();
      } else {
        if (response.status === 400 || response.status === 409 || response.status === 402 || response.status === 404) {
          operationIds.current.delete(templateId);
          try { window.sessionStorage.removeItem(storageKey); } catch {}
        }
        setError(body.message ?? "Purchase failed.");
      }
    } catch {
      setError("Purchase result is uncertain. Retrying will reuse the pending operation.");
    }
    setPendingTemplateId("");
  }

  return (
    <>
      <h1>NPC Shop</h1>
      {loading && <p>Loading shop...</p>}
      {success && <p role="status">{success}</p>}
      <div className="shop-grid">
        {shop.map((item) => (
          <article className="panel shop-item" key={item.id}>
            <ItemHoverCard item={item} className="shop-item-hover">
              <ItemArtwork size={60} />
              <div>
                <p className="eyebrow">{item.category}</p>
                <h2>{item.name}</h2>
              </div>
            </ItemHoverCard>
            <p>{item.description}</p>
            <p>Buy {item.baseBuyPrice} · Sell {item.baseSellPrice}</p>
            <button className="button-primary" type="button" disabled={pendingTemplateId === item.id} onClick={() => buy(item.id)}>
              {pendingTemplateId === item.id ? "Purchasing..." : "Buy"}
            </button>
          </article>
        ))}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </>
  );
}
