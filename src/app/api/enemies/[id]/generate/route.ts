import { NextResponse, connection } from "next/server";
import { ZodError } from "zod";
import { z } from "zod";
import { generateEnemyForEncounter } from "@/features/enemies/application/enemy-service";
import { AppError } from "@/shared/errors/app-error";
import { getSession } from "@/infrastructure/auth/session";
import { getCharacter } from "@/features/characters/application/character-service";

export const instant = false;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await connection();
    const session = await getSession();
    if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
    const character = await getCharacter();
    if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
    const { id } = await context.params;
    const input = z.object({
      encounterLevel: z.number().int().min(1).max(100),
    }).parse(await request.json());
    const enemy = await generateEnemyForEncounter(id, input.encounterLevel, character.level);
    return NextResponse.json({ enemy });
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ message: "Invalid encounter level." }, { status: 400 });
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Enemy generation failed." }, { status: 500 });
  }
}
