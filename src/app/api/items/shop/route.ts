import { NextResponse } from "next/server";
import { getShop } from "@/features/items/application/item-service";
import { AppError } from "@/shared/errors/app-error";

export const instant = false;

export async function GET() {
  try {
    return NextResponse.json({ shop: await getShop() });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    return NextResponse.json({ message: "Shop is unavailable." }, { status: 500 });
  }
}

export async function POST() {
  return NextResponse.json({
    code: "LEGACY_SHOP_DISABLED",
    message: "Generic shop purchases are disabled. Use the configured NPC merchant endpoint.",
  }, { status: 410 });
}
