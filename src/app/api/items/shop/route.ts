import { NextResponse, connection } from "next/server";
import { buyItem, getShop } from "@/features/items/application/item-service";
import { AppError } from "@/shared/errors/app-error";
import { ZodError } from "zod";

export const instant = false;

export async function GET() {
  try {
    await connection();
    return NextResponse.json({ shop: await getShop() });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    return NextResponse.json({ message: "Shop is unavailable." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await connection();
    return NextResponse.json({ inventory: await buyItem(await request.json()) });
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ message: "Invalid shop request." }, { status: 400 });
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Purchase failed." }, { status: 500 });
  }
}
