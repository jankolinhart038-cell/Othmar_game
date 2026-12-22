import { NextResponse } from "next/server";
import { unequipItem } from "@/features/items/application/item-service";
import { AppError } from "@/shared/errors/app-error";
import { ZodError } from "zod";

export const instant = false;

export async function POST(request: Request) {
  try {
    return NextResponse.json({ inventory: await unequipItem(await request.json()) });
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ message: "Invalid unequip request." }, { status: 400 });
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Unequip failed." }, { status: 500 });
  }
}
