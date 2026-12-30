import type { Prisma } from "@prisma/client";
import { ELIXIR_COOLDOWN_SECONDS } from "@/features/items/domain/merchant-config";

export type HealingOutcome = {
  hp: number;
  sufficient: boolean;
  consumedCount: number;
};

/**
 * Heals a victorious expedition with inventory healing consumables before the next encounter.
 * Consumables are selected deterministically by slot, deducting stacks in place and deleting
 * exhausted item instances so they cannot be reused or resold. When the available consumables
 * cannot move HP above the configured threshold, nothing is consumed and sufficient is false.
 */
export async function applyAutomaticHealing(
  tx: Prisma.TransactionClient,
  characterId: string,
  currentHp: number,
  maximumHp: number,
  threshold: number,
  characterLevel: number,
): Promise<HealingOutcome> {
  const thresholdHp = Math.floor(maximumHp * threshold);
  if (
    !Number.isFinite(threshold)
    || threshold <= 0
    || currentHp >= maximumHp
    || currentHp > thresholdHp
  ) {
    return { hp: currentHp, sufficient: true, consumedCount: 0 };
  }

  const targetHp = Math.min(maximumHp, thresholdHp + 1);
  const [inventory, equipped] = await Promise.all([
    tx.inventory.findUnique({
      where: { characterId },
      include: {
        entries: {
          include: { item: { include: { template: true } } },
          orderBy: [{ slotIndex: "asc" }],
        },
      },
    }),
    tx.characterEquipment.findMany({
      where: { characterId },
      select: { itemInstanceId: true },
    }),
  ]);
  const equippedIds = new Set(equipped.map((row) => row.itemInstanceId));
  const usableEntries = (inventory?.entries ?? []).filter((entry) => {
    const template = entry.item.template;
    return entry.item.ownerCharacterId === characterId
      && !equippedIds.has(entry.itemInstanceId)
      && template.behavior === "CONSUMABLE"
      && Number.isInteger(template.healingEffect)
      && (template.healingEffect ?? 0) > 0
      && template.requiredLevel <= characterLevel
      && Number.isInteger(entry.quantity)
      && entry.quantity > 0;
  });
  const cooldownRows = await tx.characterElixirCooldown.findMany({
    where: { characterId, cooldownUntil: { gt: new Date() } },
  });
  const cooldownTypes = new Set(cooldownRows.map((row) => row.elixirType));
  const availableEntries = usableEntries.filter((entry) => !cooldownTypes.has(entry.item.template.type));

  let hp = currentHp;
  let consumedCount = 0;
  const deductions: Array<{ entryId: string; itemInstanceId: string; remainingQuantity: number }> = [];
  const usedTypes = new Set<string>();
  for (const entry of availableEntries) {
    if (hp >= targetHp) break;
    let remaining = entry.quantity;
    while (remaining > 0 && hp < targetHp) {
      hp = Math.min(maximumHp, hp + entry.item.template.healingEffect!);
      remaining -= 1;
      consumedCount += 1;
    }
    deductions.push({
      entryId: entry.id,
      itemInstanceId: entry.itemInstanceId,
      remainingQuantity: remaining,
    });
    usedTypes.add(entry.item.template.type);
  }

  if (hp < targetHp) {
    return { hp: currentHp, sufficient: false, consumedCount: 0 };
  }

  for (const deduction of deductions) {
    if (deduction.remainingQuantity > 0) {
      await tx.inventoryEntry.update({
        where: { id: deduction.entryId },
        data: { quantity: deduction.remainingQuantity },
      });
    } else {
      await tx.inventoryEntry.delete({ where: { id: deduction.entryId } });
      await tx.itemInstance.delete({ where: { id: deduction.itemInstanceId } });
    }
    for (const elixirType of usedTypes) {
      await tx.characterElixirCooldown.upsert({
        where: { characterId_elixirType: { characterId, elixirType } },
        create: {
          characterId,
          elixirType,
          cooldownUntil: new Date(Date.now() + ELIXIR_COOLDOWN_SECONDS * 1000),
        },
        update: { cooldownUntil: new Date(Date.now() + ELIXIR_COOLDOWN_SECONDS * 1000) },
      });
    }
  }
  return { hp, sufficient: true, consumedCount };
}
