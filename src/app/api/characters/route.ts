import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { createCharacter, getCharacter } from "@/features/characters/application/character-service";
import { AppError } from "@/shared/errors/app-error";

export async function GET() {
  try {
    return NextResponse.json({ character: await getCharacter() });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    return NextResponse.json({ character: await createCharacter(await request.json()) }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

function handleError(error: unknown) {
  if (error instanceof ZodError) {
    return NextResponse.json({ message: error.issues[0]?.message ?? "Invalid character data." }, { status: 400 });
  }
  if (error instanceof AppError) {
    return NextResponse.json({ message: error.message }, { status: error.status });
  }
  console.error(error);
  return NextResponse.json({ message: "Character service is temporarily unavailable." }, { status: 500 });
}
