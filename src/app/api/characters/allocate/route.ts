import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { allocateAttributePoints } from "@/features/characters/application/character-service";
import { AppError } from "@/shared/errors/app-error";

export async function POST(request: Request) {
  try {
    const character = await allocateAttributePoints(await request.json());
    return NextResponse.json({ character });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ message: error.issues[0]?.message ?? "Invalid allocation." }, { status: 400 });
    }
    if (error instanceof AppError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error(error);
    return NextResponse.json({ message: "Allocation is temporarily unavailable." }, { status: 500 });
  }
}
