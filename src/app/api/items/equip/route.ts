import { NextResponse } from "next/server";
import { equipItem } from "@/features/items/application/item-service";
import { AppError } from "@/shared/errors/app-error";
import { ZodError } from "zod";

export const instant = false;

export async function POST(request: Request) {
  try {
    return NextResponse.json({ inventory: await equipItem(await request.json()) });
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ message: "Invalid equip request." }, { status: 400 });
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Equip failed." }, { status: 500 });
  }
}
