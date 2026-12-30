import { NextResponse } from "next/server";
import { claimTemporaryItem } from "@/features/items/application/item-service";
import { AppError } from "@/shared/errors/app-error";

export async function POST(request: Request) {
  try {
    return NextResponse.json({ inventory: await claimTemporaryItem(await request.json()) });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Temporary storage claim failed." }, { status: 500 });
  }
}
