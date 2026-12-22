"use client";

import { useEffect, useState } from "react";
import type { InventoryDto } from "@/features/items/contracts/item";
import { EQUIPMENT_SLOTS } from "@/features/items/domain/equipment";

export default function EquipmentPage() {
  const [inventory, setInventory] = useState<InventoryDto | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const response = await fetch("/api/items/inventory", { cache: "no-store" });
      const body = await response.json();
      if (response.ok) setInventory(body.inventory);
      else setError(body.message ?? "Equipment could not be loaded.");
    } catch {
      setError("Could not connect to the equipment service.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function unequip(slot: string) {
    setError("");
    const response = await fetch("/api/items/unequip", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slot }),
    });
    const body = await response.json();
    if (response.ok) setInventory(body.inventory);
    else setError(body.message ?? "Unequip failed.");
  }

  return (
    <>
      <h1>Equipment</h1>
      {loading && <p>Loading equipment...</p>}
      {!loading && error && <p className="form-error" role="alert">{error}</p>}
      {inventory && <div className="equipment-grid">
        {EQUIPMENT_SLOTS.map((slot) => {
          const item = inventory?.equipment[slot];
          return (
            <section className="equipment-slot panel" key={slot}>
              <h2>{slot.replaceAll("_", " ")}</h2>
              {item ? (
                <>
                  <strong className={`rarity-${item.rarity.toLowerCase()}`}>{item.name}</strong>
                  <p>Level {item.itemLevel} · {item.rarity}</p>
                  <button className="button-secondary" type="button" onClick={() => unequip(slot)}>Unequip</button>
                </>
              ) : <p className="empty-slot">EMPTY</p>}
            </section>
          );
        })}
      </div>}
    </>
  );
}
