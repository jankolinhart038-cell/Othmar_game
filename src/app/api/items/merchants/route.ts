import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getMerchants, purchaseMerchantOffer, rerollMerchantStock } from "@/features/items/application/merchant-service";
import { AppError } from "@/shared/errors/app-error";

export async function GET() {
  try {
    return NextResponse.json({ merchants: await getMerchants() });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Merchants are unavailable." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as Record<string, unknown>;
    if (body.action === "purchase") {
      return NextResponse.json({ inventory: await purchaseMerchantOffer(body) });
    }
    if (body.action === "reroll") {
      return NextResponse.json({ merchant: await rerollMerchantStock(body) });
    }
    return NextResponse.json({ message: "Invalid merchant action." }, { status: 400 });
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ message: "Invalid merchant request." }, { status: 400 });
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Merchant action failed." }, { status: 500 });
  }
}
