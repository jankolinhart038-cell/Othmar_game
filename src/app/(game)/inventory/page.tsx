"use client";

import { useEffect, useState } from "react";
import type { CharacterDto } from "@/features/characters/contracts/character";
import type { InventoryDto, ItemDto } from "@/features/items/contracts/item";
import { CharacterEquipmentLayout } from "@/components/characters/character-equipment-layout";
import { ItemArtwork } from "@/components/items/item-artwork";

type TemporaryItem = ItemDto & { depositedAt: string; expiresAt: string };
type Notification = { id: string; type: string; itemInstanceId: string | null; dueAt: string };
type Snapshot = {
  maximumHp: number;
  armor: number;
  magicalDefense: number;
  evadeChance: number;
  criticalChance: number;
  criticalDamageMultiplier: number;
  damageMitigation: number;
  physicalArmorPenetration: number;
  magicalDefensePenetration: number;
  weapon: { minDamage: number; maxDamage: number } | null;
};

export default function InventoryPage() {
  const [inventory, setInventory] = useState<InventoryDto | null>(null);
  const [character, setCharacter] = useState<CharacterDto | null>(null);
  const [temporary, setTemporary] = useState<TemporaryItem[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [tab, setTab] = useState<"inventory" | "temporary" | "notifications">("inventory");
  const [selected, setSelected] = useState<ItemDto | null>(null);
  const [comparison, setComparison] = useState<{ current: Snapshot; candidate: Snapshot } | null>(null);
  const [bulk, setBulk] = useState<string[]>([]);
  const [confirmBulk, setConfirmBulk] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    const [i, c] = await Promise.all([
      fetch("/api/items/inventory", { cache: "no-store" }),
      fetch("/api/characters", { cache: "no-store" }),
    ]);
    const ib = await i.json();
    const cb = await c.json();
    if (!i.ok) throw new Error(ib.message ?? "Inventory could not be loaded.");
    if (!c.ok) throw new Error(cb.message ?? "Character could not be loaded.");
    setInventory(ib.inventory);
    setCharacter(cb.character);
  }

  async function loadTab(next: typeof tab) {
    setTab(next);
    if (next === "temporary") {
      const r = await fetch("/api/items/inventory?tab=temporary", { cache: "no-store" });
      const b = await r.json();
      if (r.ok) setTemporary(b.temporary);
    }
    if (next === "notifications") {
      const r = await fetch("/api/items/inventory?tab=notifications", { cache: "no-store" });
      const b = await r.json();
      if (r.ok) setNotifications(b.notifications);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load().catch((e: Error) => setError(e.message)).finally(() => setLoading(false));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function equip(item: ItemDto) {
    const r = await fetch("/api/items/equip", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemInstanceId: item.id, slot: item.equipmentSlot }),
    });
    const b = await r.json();
    if (r.ok) { setInventory(b.inventory); setSelected(null); setComparison(null); }
    else setError(b.message ?? "Equip failed.");
  }

  async function sell(item: ItemDto) {
    const r = await fetch("/api/items/sell", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemInstanceId: item.id, operationId: crypto.randomUUID() }),
    });
    const b = await r.json();
    if (r.ok) { setInventory(b.inventory); setSelected(null); }
    else setError(b.message ?? "Sale failed.");
  }

  async function use(item: ItemDto) {
    const r = await fetch("/api/items/inventory", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemInstanceId: item.id }),
    });
    const b = await r.json();
    if (r.ok) { await load(); setSelected(null); }
    else setError(b.message ?? "Use failed.");
  }

  async function bulkSell() {
    const r = await fetch("/api/items/sell", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemInstanceIds: bulk, operationId: crypto.randomUUID() }),
    });
    const b = await r.json();
    if (r.ok) { setInventory(b.inventory); setBulk([]); setConfirmBulk(false); }
    else setError(b.message ?? "Bulk sale failed.");
  }

  async function claim(item: TemporaryItem) {
    const r = await fetch("/api/items/temporary", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemInstanceId: item.id }),
    });
    const b = await r.json();
    if (r.ok) { setInventory(b.inventory); await loadTab("temporary"); }
    else setError(b.message ?? "Claim failed.");
  }

  async function expand() {
    const r = await fetch("/api/items/inventory", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ operationId: crypto.randomUUID() }),
    });
    const b = await r.json();
    if (r.ok) setInventory(b.inventory);
    else setError(b.message ?? "Expansion failed.");
  }

  async function selectItem(item: ItemDto) {
    setSelected(item);
    setComparison(null);
    if (item.equipmentSlot) {
      const r = await fetch("/api/items/compare", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemInstanceId: item.id }),
      });
      const b = await r.json();
      if (r.ok) setComparison(b.comparison);
    }
  }

  async function readNotification(id: string) {
    await fetch("/api/items/notifications/read", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notificationId: id }),
    });
    await loadTab("notifications");
  }

  const selectedBulk = inventory?.entries.filter((item) => bulk.includes(item.id)) ?? [];
  const bulkTotal = selectedBulk.reduce((sum, item) => sum + item.baseSellPrice, 0);
  const statKeys = ["maximumHp", "armor", "magicalDefense", "evadeChance", "criticalChance", "criticalDamageMultiplier", "damageMitigation", "physicalArmorPenetration", "magicalDefensePenetration"] as const;

  return (
    <>
      <h1>Inventory</h1>
      {loading ? <p>Loading inventory...</p> : inventory && character ? (
        <>
          <CharacterEquipmentLayout character={character} inventory={inventory} />
          <div className="inventory-tabs">
            <button type="button" onClick={() => loadTab("inventory")}>Inventory</button>
            <button type="button" onClick={() => loadTab("temporary")}>Temporary Storage</button>
            <button type="button" onClick={() => loadTab("notifications")}>Notifications</button>
          </div>
          {tab === "inventory" && (
            <>
              <header className="inventory-section-heading">
                <h2>Inventory</h2>
                <span>{inventory.entries.length} / {inventory.capacity} slots</span>
                {inventory.nextExpansion && (
                  <button type="button" className="button-secondary" onClick={expand}>
                    Expand +{inventory.nextExpansion.slots} for {inventory.nextExpansion.goldCost} gold
                  </button>
                )}
              </header>
              <div className="inventory-layout">
                <section className="inventory-grid">
                  {inventory.entries.map((item) => (
                    <button type="button" key={item.id} className="inventory-slot" onClick={() => selectItem(item)}>
                      <ItemArtwork size={48} />
                      <strong>{item.name}</strong>
                      <small>Lv. {item.itemLevel}{item.stackable ? ` x${item.quantity}` : ""}</small>
                      <input type="checkbox" checked={bulk.includes(item.id)} onChange={() => setBulk((v) =>
                        v.includes(item.id) ? v.filter((id) => id !== item.id) : [...v, item.id]
                      )} onClick={(e) => e.stopPropagation()} aria-label={`Select ${item.name}`} />
                    </button>
                  ))}
                </section>
                <aside className="item-detail panel">
                  {selected ? <>
                    <h2>{selected.name}</h2>
                    <p>{selected.description}</p>
                    <p>Level {selected.itemLevel} · Required {selected.requiredLevel}</p>
                    <p>Sell value: {selected.baseSellPrice} gold</p>
                    {selected.equipmentSlot && <button type="button" onClick={() => equip(selected)}>Equip</button>}
                    {selected.category === "CONSUMABLE" && <button type="button" onClick={() => use(selected)}>Use</button>}
                    {selected.equippedSlot ? <p>Equipped items cannot be sold.</p> :
                      <button type="button" onClick={() => sell(selected)}>Sell</button>}
                    {comparison && (
                      <div>
                        <h3>Combat stat comparison</h3>
                        {statKeys.map((key) => (
                          <p key={key}>{key}: {comparison.current[key]} → {comparison.candidate[key]} ({comparison.candidate[key] - comparison.current[key]})</p>
                        ))}
                        <p>Weapon damage: {comparison.current.weapon?.minDamage ?? 0}-{comparison.current.weapon?.maxDamage ?? 0} → {comparison.candidate.weapon?.minDamage ?? 0}-{comparison.candidate.weapon?.maxDamage ?? 0}</p>
                      </div>
                    )}
                  </> : <p>Select an item.</p>}
                </aside>
              </div>
              {bulk.length > 0 && <button type="button" onClick={() => setConfirmBulk(true)}>Bulk sell {bulk.length} items</button>}
              {confirmBulk && (
                <div className="panel">
                  <h2>Confirm bulk sale</h2>
                  {selectedBulk.map((item) => <p key={item.id}>{item.name} · {item.baseSellPrice} gold</p>)}
                  <strong>Total: {bulkTotal} gold</strong>
                  <button type="button" onClick={bulkSell}>Confirm sale</button>
                  <button type="button" onClick={() => setConfirmBulk(false)}>Cancel</button>
                </div>
              )}
            </>
          )}
          {tab === "temporary" && (
            <section>
              <h2>Temporary Storage</h2>
              {temporary.map((item) => (
                <article className="panel" key={item.id}>
                  <strong>{item.name}</strong>
                  <p>Expires {new Date(item.expiresAt).toLocaleString()}</p>
                  <button type="button" onClick={() => claim(item)}>Claim</button>
                </article>
              ))}
            </section>
          )}
          {tab === "notifications" && (
            <section>
              <h2>Notifications</h2>
              {notifications.map((n) => (
                <article className="panel" key={n.id}>
                  <p>{n.type === "TEMP_STORAGE_DEPOSIT" ? "Item entered temporary storage." : "Temporary storage item expires in 12 hours."}</p>
                  <button type="button" onClick={() => readNotification(n.id)}>Mark read</button>
                </article>
              ))}
            </section>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
        </>
      ) : null}
    </>
  );
}
