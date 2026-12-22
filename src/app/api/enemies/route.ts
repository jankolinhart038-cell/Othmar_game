import { NextResponse, connection } from "next/server";
import { ZodError } from "zod";
import { createEnemyTemplate, listEnemyTemplates } from "@/features/enemies/application/enemy-service";
import { AppError } from "@/shared/errors/app-error";

export const instant = false;

export async function GET() {
  try {
    await connection();
    return NextResponse.json({ enemies: await listEnemyTemplates() });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Enemy templates are unavailable." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await connection();
    return NextResponse.json({ enemy: await createEnemyTemplate(await request.json()) }, { status: 201 });
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ message: error.issues[0]?.message ?? "Invalid enemy template." }, { status: 400 });
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Enemy template creation failed." }, { status: 500 });
  }
}
