import { NextResponse, connection } from "next/server";
import { listCombatReports } from "@/features/combat/application/combat-service";
import { AppError } from "@/shared/errors/app-error";

export const instant = false;

export async function GET() {
  await connection();
  try {
    return NextResponse.json({ reports: await listCombatReports() });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Combat reports are unavailable." }, { status: 500 });
  }
}
