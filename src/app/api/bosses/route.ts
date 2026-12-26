import { NextResponse, connection } from "next/server";
import { getBossEncounters } from "@/features/combat/application/boss-service";
import { AppError } from "@/shared/errors/app-error";

export const instant = false;

export async function GET() {
  await connection();
  try {
    return NextResponse.json(await getBossEncounters());
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Boss encounters are unavailable." }, { status: 500 });
  }
}
