import { NextResponse, connection } from "next/server";
import { ZodError } from "zod";
import { startBossEncounter } from "@/features/combat/application/boss-service";
import { AppError } from "@/shared/errors/app-error";

export const instant = false;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  await connection();
  try {
    const { id } = await context.params;
    const encounter = await startBossEncounter({
      bossId: id,
      idempotencyKey: request.headers.get("Idempotency-Key"),
    });
    return NextResponse.json({ encounter });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ message: "Boss encounter request is invalid." }, { status: 400 });
    }
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Boss encounter could not be resolved." }, { status: 500 });
  }
}
