"use client";

import { useEffect, useRef, useState } from "react";
import type { InventoryDto, ItemDto } from "@/features/items/contracts/item";

export default function InventoryPage() {
  const [inventory, setInventory] = useState<InventoryDto | null>(null);
  const [selected, setSelected] = useState<ItemDto | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const saleOperationIds = useRef(new Map<string, string>());

  async function load() {
    try {
      const response = await fetch("/api/items/inventory", { cache: "no-store" });
      const body = await response.json();
      if (response.ok) setInventory(body.inventory);
      else setError(body.message ?? "Inventory could not be loaded.");
    } catch {
      setError("Could not connect to the inventory service.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function equip(item: ItemDto) {
    setError("");
    const response = await fetch("/api/items/equip", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemInstanceId: item.id, slot: item.equipmentSlot }),
    });
    const body = await response.json();
    if (response.ok) setInventory(body.inventory);
    else setError(body.message ?? "Equip failed.");
  }

  async function sell(item: ItemDto) {
    setError("");
    const storageKey = `othmar.pending.sale.${item.id}`;
    let operationId = saleOperationIds.current.get(item.id);
    if (!operationId) {
      try { operationId = window.sessionStorage.getItem(storageKey) ?? undefined; } catch {}
    }
    if (!operationId) {
      operationId = crypto.randomUUID();
      saleOperationIds.current.set(item.id, operationId);
      try { window.sessionStorage.setItem(storageKey, operationId); } catch {}
    }
    try {
      const response = await fetch("/api/items/sell", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemInstanceId: item.id, operationId }),
      });
      const body = await response.json();
      if (response.ok) {
        saleOperationIds.current.delete(item.id);
        try { window.sessionStorage.removeItem(storageKey); } catch {}
        setInventory(body.inventory);
        setSelected(null);
      } else {
        if (response.status === 400 || response.status === 409 || response.status === 404) {
          saleOperationIds.current.delete(item.id);
          try { window.sessionStorage.removeItem(storageKey); } catch {}
        }
        setError(body.message ?? "Sale failed.");
      }
    } catch {
      setError("Sale result is uncertain. Retrying will reuse the pending operation.");
    }
  }

  return (
    <>
      <h1>Inventory</h1>
      {loading ? (
        <p>Loading inventory...</p>
      ) : inventory ? (
        <div className="inventory-layout">
          <section className="inventory-grid" aria-label="Inventory slots">
            {Array.from({ length: inventory.capacity }, (_, slot) => {
              const item = inventory.entries.find((entry) => entry.slotIndex === slot);
              return (
                <button
                  type="button"
                  key={slot}
                  className={selected?.id === item?.id ? "inventory-slot selected" : "inventory-slot"}
                  onClick={() => setSelected(item ?? null)}
                  aria-label={item ? item.name : `Empty slot ${slot + 1}`}
                >
                  {item ? (
                    <>
                      <span className={`rarity-${item.rarity.toLowerCase()}`}>{item.rarity}</span>
                      <strong>{item.name}</strong>
                      <small>Lv. {item.itemLevel}{item.stackable ? ` x${item.quantity}` : ""}</small>
                    </>
                  ) : <span className="empty-slot">EMPTY</span>}
                </button>
              );
            })}
          </section>
          <aside className="item-detail panel">
            <h2>Item detail</h2>
            {selected ? (
              <>
                <p className={`rarity-${selected.rarity.toLowerCase()}`}>{selected.rarity} {selected.type}</p>
                <h3>{selected.name}</h3>
                <p>{selected.description}</p>
                <p>Level {selected.itemLevel} · Required {selected.requiredLevel}</p>
                <dl>
                  {Object.entries(selected.baseStats).map(([stat, value]) => <div key={stat}><dt>{stat}</dt><dd>{value}</dd></div>)}
                  {selected.affixes.map((affix, index) => <div key={index}><dt>{affix.stat}</dt><dd>{affix.value}</dd></div>)}
                </dl>
                {selected.equipmentSlot && <button className="button-primary" type="button" onClick={() => equip(selected)}>Equip</button>}
                <button className="button-secondary" type="button" onClick={() => sell(selected)}>Sell for {selected.baseSellPrice}</button>
              </>
            ) : <p>Select an occupied slot.</p>}
            {error && <p className="form-error" role="alert">{error}</p>}
          </aside>
        </div>
      ) : null}
      {!loading && !inventory && error && (
        <p className="form-error" role="alert">{error}</p>
      )}
    </>
  );
}
