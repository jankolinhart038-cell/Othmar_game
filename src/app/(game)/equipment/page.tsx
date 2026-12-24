"use client";

import { useEffect, useState } from "react";
import type { CharacterDto } from "@/features/characters/contracts/character";
import type { InventoryDto } from "@/features/items/contracts/item";
import type { EquipmentSlot } from "@/features/items/domain/types";
import { CharacterEquipmentLayout } from "@/components/characters/character-equipment-layout";

export default function EquipmentPage() {
  const [inventory, setInventory] = useState<InventoryDto | null>(null);
  const [character, setCharacter] = useState<CharacterDto | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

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
      if (!inventoryResponse.ok) setError(inventoryBody.message ?? "Equipment could not be loaded.");
      else if (!characterResponse.ok || !characterBody.character) {
        setError(characterBody.message ?? "Character could not be loaded.");
      } else {
        setInventory(inventoryBody.inventory);
        setCharacter(characterBody.character);
      }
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

  async function unequip(slot: EquipmentSlot) {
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
      {inventory && character && (
        <CharacterEquipmentLayout character={character} inventory={inventory} onUnequip={unequip} />
      )}
    </>
  );
}
