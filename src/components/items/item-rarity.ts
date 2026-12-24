import type { ItemRarity } from "@/features/items/domain/types";

export type ItemRarityPresentation = {
  key: ItemRarity | "UNKNOWN";
  label: string | null;
  accent: string;
  frameSrc: string;
  className: string;
};

export const ITEM_RARITY_PRESENTATION: Readonly<Record<ItemRarity, ItemRarityPresentation>> = {
  COMMON: {
    key: "COMMON",
    label: "Common",
    accent: "#b8ab96",
    frameSrc: "/assets/UI/common_item.png",
    className: "item-rarity-common",
  },
  UNCOMMON: {
    key: "UNCOMMON",
    label: "Uncommon",
    accent: "#7fb069",
    frameSrc: "/assets/UI/uncommon_item.png",
    className: "item-rarity-uncommon",
  },
  RARE: {
    key: "RARE",
    label: "Rare",
    accent: "#6aa8d8",
    frameSrc: "/assets/UI/rare_item.png",
    className: "item-rarity-rare",
  },
  EPIC: {
    key: "EPIC",
    label: "Epic",
    accent: "#b07ad6",
    frameSrc: "/assets/UI/epic_item.png",
    className: "item-rarity-epic",
  },
  LEGENDARY: {
    key: "LEGENDARY",
    label: "Legendary",
    accent: "#d6a04a",
    frameSrc: "/assets/UI/legendary_item.png",
    className: "item-rarity-legendary",
  },
};

const UNKNOWN_RARITY_PRESENTATION: ItemRarityPresentation = {
  key: "UNKNOWN",
  label: null,
  accent: "#a8a8a8",
  frameSrc: "/assets/UI/basic_item.png",
  className: "item-rarity-unknown",
};

function isItemRarity(value: string): value is ItemRarity {
  return Object.prototype.hasOwnProperty.call(ITEM_RARITY_PRESENTATION, value);
}

export function getItemRarityPresentation(
  rarity: string | null | undefined,
): ItemRarityPresentation {
  const normalized = rarity?.trim().toUpperCase();
  if (normalized && isItemRarity(normalized)) {
    return ITEM_RARITY_PRESENTATION[normalized];
  }

  return {
    ...UNKNOWN_RARITY_PRESENTATION,
    label: rarity?.trim() || null,
  };
}
