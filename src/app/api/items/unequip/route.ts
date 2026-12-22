import { NextResponse, connection } from "next/server";
import { unequipItem } from "@/features/items/application/item-service";
import { AppError } from "@/shared/errors/app-error";

export const instant = false;

export async function POST(request: Request) {
  try {
    await connection();
    return NextResponse.json({ inventory: await unequipItem(await request.json()) });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Unequip failed." }, { status: 500 });
  }
}
