import { NextResponse } from "next/server";
import { getEquipmentComparison } from "@/features/items/application/item-service";
import { AppError } from "@/shared/errors/app-error";

export async function POST(request: Request) {
  try {
    return NextResponse.json({ comparison: await getEquipmentComparison(await request.json()) });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Equipment comparison failed." }, { status: 500 });
  }
}
