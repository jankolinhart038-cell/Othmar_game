import { NextResponse, connection } from "next/server";
import { getCombatReport } from "@/features/combat/application/combat-service";
import { AppError } from "@/shared/errors/app-error";

export const instant = false;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  await connection();
  try {
    const { id } = await context.params;
    return NextResponse.json({ report: await getCombatReport(id) });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Combat report is unavailable." }, { status: 500 });
  }
}
