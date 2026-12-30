import { z } from "zod";
import { prisma } from "@/infrastructure/database/client";
import { getSession } from "@/infrastructure/auth/session";
import { AppError } from "@/shared/errors/app-error";
import { bossPhaseSchema, enemyAbilitySchema, enemyTemplateSchema } from "../domain/validation";
import { generateEnemySnapshot } from "../domain/generator";
import type { EnemyTemplate } from "../domain/types";
import { DEMO_ENEMY_TEMPLATES, findDemoEnemyTemplate } from "../infrastructure/demo-enemy-store";
import { usesDemoPersistence } from "@/infrastructure/database/persistence-mode";

function usesDemoEnemies() {
  return usesDemoPersistence();
}

export function templateFromPrisma(record: {
  id: string; name: string; slug: string; description: string;
  imagePath: string | null; weaponImagePath: string | null;
  rank: "NORMAL"|"ELITE"|"BOSS"; archetype: "BEAST"|"WARRIOR"|"TANK"|"ASSASSIN"|"MAGE"|"GUARDIAN"|"BALANCED";
  attackType: "PHYSICAL"|"MAGICAL"; minLevel: number; maxLevel: number;
  statOverrides: unknown; rewardOverrides: unknown; difficulty: number; isActive: boolean; version: number;
  abilities: unknown; bossPhases: unknown; locationSlug: string | null; storyQuestSlug?: string | null;
  isStoryBoss: boolean; failureCooldownSeconds: number;
}): EnemyTemplate {
  const abilities = z.array(enemyAbilitySchema).safeParse(record.abilities);
  const bossPhases = z.array(bossPhaseSchema).safeParse(record.bossPhases);
  if (!abilities.success || !bossPhases.success) {
    throw new AppError("Enemy combat configuration is invalid.", "INVALID_ENEMY_CONFIGURATION", 500);
  }
  return {
    id: record.id,
    name: record.name,
    slug: record.slug,
    description: record.description,
    imagePath: record.imagePath,
    weaponImagePath: record.weaponImagePath,
    rank: record.rank,
    archetype: record.archetype,
    attackType: record.attackType,
    minLevel: record.minLevel,
    maxLevel: record.maxLevel,
    statOverrides: record.statOverrides as EnemyTemplate["statOverrides"],
    rewardOverrides: record.rewardOverrides as EnemyTemplate["rewardOverrides"],
    abilities: abilities.data,
    bossPhases: bossPhases.data,
    locationSlug: record.locationSlug,
    storyQuestSlug: record.storyQuestSlug,
    isStoryBoss: record.isStoryBoss,
    failureCooldownSeconds: record.failureCooldownSeconds,
    difficulty: record.difficulty,
    isActive: record.isActive,
    version: record.version,
  };
}

async function requireAdmin() {
  const session = await getSession();
  if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  if (session.role !== "ADMIN") throw new AppError("Administrator role required.", "FORBIDDEN", 403);
  return session;
}

export async function listEnemyTemplates() {
  if (usesDemoEnemies()) return DEMO_ENEMY_TEMPLATES.filter((template) => template.isActive);
  const records = await prisma.enemyTemplate.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
  });
  return records.map(templateFromPrisma);
}

export async function getEnemyTemplate(idOrSlug: string) {
  if (usesDemoEnemies()) {
    const template = findDemoEnemyTemplate(idOrSlug);
    if (!template) throw new AppError("Enemy template not found.", "ENEMY_NOT_FOUND", 404);
    return template;
  }
  const record = await prisma.enemyTemplate.findFirst({
    where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
  });
  if (!record) throw new AppError("Enemy template not found.", "ENEMY_NOT_FOUND", 404);
  return templateFromPrisma(record);
}

export async function createEnemyTemplate(input: unknown) {
  await requireAdmin();
  const data = enemyTemplateSchema.parse(input);
  if (usesDemoEnemies()) throw new AppError("Template creation requires PostgreSQL.", "DATABASE_REQUIRED", 503);
  try {
    const record = await prisma.enemyTemplate.create({
      data: {
        ...data,
        statOverrides: data.statOverrides,
        rewardOverrides: data.rewardOverrides,
        abilities: data.abilities,
        bossPhases: data.bossPhases,
      },
    });
    await prisma.enemyTemplateEvent.create({
      data: { templateId: record.id, action: "CREATED", payload: { slug: record.slug } },
    });
    return templateFromPrisma(record);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      throw new AppError("Enemy template slug already exists.", "ENEMY_SLUG_EXISTS", 409);
    }
    throw error;
  }
}

export async function updateEnemyTemplate(id: string, input: unknown) {
  await requireAdmin();
  const data = enemyTemplateSchema.parse(input);
  if (usesDemoEnemies()) throw new AppError("Template updates require PostgreSQL.", "DATABASE_REQUIRED", 503);
  const record = await prisma.enemyTemplate.update({
    where: { id },
    data: {
      ...data,
      statOverrides: data.statOverrides,
      rewardOverrides: data.rewardOverrides,
      abilities: data.abilities,
      bossPhases: data.bossPhases,
      version: { increment: 1 },
    },
  });
  await prisma.enemyTemplateEvent.create({
    data: { templateId: record.id, action: "UPDATED", payload: { version: record.version } },
  });
  return templateFromPrisma(record);
}

export async function deactivateEnemyTemplate(id: string) {
  await requireAdmin();
  if (usesDemoEnemies()) throw new AppError("Template updates require PostgreSQL.", "DATABASE_REQUIRED", 503);
  const record = await prisma.enemyTemplate.update({
    where: { id },
    data: { isActive: false, version: { increment: 1 } },
  });
  await prisma.enemyTemplateEvent.create({
    data: { templateId: record.id, action: "DEACTIVATED" },
  });
  return templateFromPrisma(record);
}

export async function generateEnemyForEncounter(templateIdOrSlug: string, encounterLevel: number, playerLevel: number) {
  const template = await getEnemyTemplate(templateIdOrSlug);
  if (!template.isActive) throw new AppError("Enemy template is inactive.", "ENEMY_INACTIVE", 409);
  return generateEnemySnapshot(template, encounterLevel, playerLevel);
}
