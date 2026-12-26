import { NextResponse, connection } from "next/server";
import { getCombatResult, startCombat } from "@/features/combat/application/combat-service";
import { AppError } from "@/shared/errors/app-error";

export const instant = false;

export async function POST() {
  try {
    await connection();
    await startCombat();
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Combat could not be resolved." }, { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    await connection();
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return NextResponse.json({ message: "Combat id is required." }, { status: 400 });
    return NextResponse.json({ combat: await getCombatResult(id) });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Combat result is unavailable." }, { status: 500 });
  }
}
