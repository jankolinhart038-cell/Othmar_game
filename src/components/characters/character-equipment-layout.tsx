import type { CharacterDto } from "@/features/characters/contracts/character";
import type { InventoryDto } from "@/features/items/contracts/item";
import type { EquipmentSlot } from "@/features/items/domain/types";
import { CharacterPortrait } from "./character-portrait";
import { ItemArtwork } from "@/components/items/item-artwork";
import { ItemHoverCard } from "@/components/items/item-hover-card";
import { getItemRarityPresentation } from "@/components/items/item-rarity";

const LEFT_SLOTS = ["HELMET", "CHEST", "PANTS", "BOOTS"] as const satisfies readonly EquipmentSlot[];
const RIGHT_SLOTS = [
  "WEAPON",
  "OFF_HAND",
  "GLOVES",
  "SPECIAL_1",
  "SPECIAL_2",
  "SPECIAL_3",
] as const satisfies readonly EquipmentSlot[];

const SLOT_LABELS: Record<EquipmentSlot, string> = {
  HELMET: "Helmet",
  CHEST: "Chest",
  WEAPON: "Weapon",
  OFF_HAND: "Off hand",
  PANTS: "Pants",
  GLOVES: "Gloves",
  BOOTS: "Boots",
  SPECIAL_1: "Special 1",
  SPECIAL_2: "Special 2",
  SPECIAL_3: "Special 3",
};

function EquipmentSlotCard({
  slot,
  inventory,
  onUnequip,
}: {
  slot: EquipmentSlot;
  inventory: InventoryDto;
  onUnequip?: (slot: EquipmentSlot) => void;
}) {
  const item = inventory.equipment[slot];

  return (
    <article className="equipment-slot-card" data-equipped={Boolean(item)}>
      <span className="equipment-slot-label">{SLOT_LABELS[slot]}</span>
      {item ? (
        <>
          <ItemHoverCard item={item} className="equipment-item-hover">
            <ItemArtwork size={48} />
            <strong>{item.name}</strong>
            <span className={`item-rarity-label ${getItemRarityPresentation(item.rarity).className}`}>
              {getItemRarityPresentation(item.rarity).label} · Lv. {item.itemLevel}
            </span>
          </ItemHoverCard>
          {onUnequip && (
            <button type="button" className="button-secondary" onClick={() => onUnequip(slot)}>
              Unequip
            </button>
          )}
        </>
      ) : (
        <span className="empty-slot">Empty</span>
      )}
    </article>
  );
}

export function CharacterEquipmentLayout({
  character,
  inventory,
  onUnequip,
}: {
  character: CharacterDto;
  inventory: InventoryDto;
  onUnequip?: (slot: EquipmentSlot) => void;
}) {
  return (
    <section className="character-equipment-section" aria-label="Character equipment">
      <div className="equipment-formation">
        <div className="equipment-side equipment-side-left">
          {LEFT_SLOTS.map((slot) => (
            <EquipmentSlotCard key={slot} slot={slot} inventory={inventory} onUnequip={onUnequip} />
          ))}
        </div>
        <div className="equipment-center">
          <div className="equipment-character-heading">
            <span>Level {character.level} · {character.race}</span>
          </div>
          <CharacterPortrait
            race={character.race}
            appearance={character.appearance}
            name={character.name}
            showSummary={false}
          />
        </div>
        <div className="equipment-side equipment-side-right">
          {RIGHT_SLOTS.map((slot) => (
            <EquipmentSlotCard key={slot} slot={slot} inventory={inventory} onUnequip={onUnequip} />
          ))}
        </div>
      </div>
    </section>
  );
}
