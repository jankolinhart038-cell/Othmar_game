"use client";

import { useEffect, useRef, useState } from "react";
import type { CharacterDto } from "@/features/characters/contracts/character";
import type { InventoryDto, ItemDto } from "@/features/items/contracts/item";
import { CharacterEquipmentLayout } from "@/components/characters/character-equipment-layout";
import { ItemArtwork } from "@/components/items/item-artwork";
import { ItemHoverCard } from "@/components/items/item-hover-card";
import { getItemRarityPresentation } from "@/components/items/item-rarity";

export default function InventoryPage() {
  const [inventory, setInventory] = useState<InventoryDto | null>(null);
  const [character, setCharacter] = useState<CharacterDto | null>(null);
  const [selected, setSelected] = useState<ItemDto | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const saleOperationIds = useRef(new Map<string, string>());

  async function load() {
    try {
      const [inventoryResponse, characterResponse] = await Promise.all([
        fetch("/api/items/inventory", { cache: "no-store" }),
        fetch("/api/characters", { cache: "no-store" }),
      ]);
      const [inventoryBody, characterBody] = await Promise.all([
        inventoryResponse.json(),
        characterResponse.json(),
      ]);
      if (!inventoryResponse.ok) setError(inventoryBody.message ?? "Inventory could not be loaded.");
      else if (!characterResponse.ok || !characterBody.character) {
        setError(characterBody.message ?? "Character could not be loaded.");
      } else {
        setInventory(inventoryBody.inventory);
        setCharacter(characterBody.character);
      }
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
      ) : inventory && character ? (
        <>
          <CharacterEquipmentLayout character={character} inventory={inventory} />
          <section className="inventory-section" aria-labelledby="inventory-items-heading">
            <header className="inventory-section-heading">
              <div>
                <p className="eyebrow">Items carried</p>
                <h2 id="inventory-items-heading">Inventory</h2>
              </div>
              <span>{inventory.entries.length} / {inventory.capacity} slots</span>
            </header>
            <div className="inventory-layout">
              <section className="inventory-grid" aria-label="Inventory slots">
                {Array.from({ length: inventory.capacity }, (_, slot) => {
                  const item = inventory.entries.find((entry) => entry.slotIndex === slot);
                  if (!item) {
                    return (
                      <button
                        type="button"
                        key={slot}
                        className="inventory-slot"
                        onClick={() => setSelected(null)}
                        aria-label={`Empty slot ${slot + 1}`}
                      >
                        <span className="empty-slot">EMPTY</span>
                      </button>
                    );
                  }

                  const rarity = getItemRarityPresentation(item.rarity);
                  return (
                    <ItemHoverCard item={item} className="item-hover-card--inventory" key={slot}>
                      <button
                        type="button"
                        className={selected?.id === item.id ? "inventory-slot selected" : "inventory-slot"}
                        data-rarity={rarity.key.toLowerCase()}
                        onClick={() => setSelected(item)}
                        aria-label={item.name}
                      >
                        <ItemArtwork size={48} />
                        <span className={`item-rarity-label ${rarity.className}`}>{rarity.label}</span>
                        <strong>{item.name}</strong>
                        <small>Lv. {item.itemLevel}{item.stackable ? ` x${item.quantity}` : ""}</small>
                      </button>
                    </ItemHoverCard>
                  );
                })}
              </section>
              <aside className="item-detail panel">
                <h2>Item detail</h2>
                {selected ? (
                  <>
                    <div className="item-detail-heading">
                      <ItemHoverCard item={selected} className="item-detail-artwork">
                        <ItemArtwork size={68} />
                      </ItemHoverCard>
                      <div>
                        <p className={`item-rarity-label ${getItemRarityPresentation(selected.rarity).className}`}>
                          {getItemRarityPresentation(selected.rarity).label} {selected.type}
                        </p>
                        <h3>{selected.name}</h3>
                      </div>
                    </div>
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
          </section>
        </>
      ) : null}
      {!loading && (!inventory || !character) && error && (
        <p className="form-error" role="alert">{error}</p>
      )}
    </>
  );
}
