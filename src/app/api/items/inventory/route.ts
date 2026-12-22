import { NextResponse } from "next/server";
import { connection } from "next/server";
import { getInventory } from "@/features/items/application/item-service";
import { AppError } from "@/shared/errors/app-error";

export const instant = false;

export async function GET() {
  try {
    await connection();
    return NextResponse.json({ inventory: await getInventory() });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Inventory is temporarily unavailable." }, { status: 500 });
  }
}
