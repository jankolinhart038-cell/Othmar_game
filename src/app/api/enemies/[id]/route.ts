import { NextResponse, connection } from "next/server";
import { ZodError } from "zod";
import { deactivateEnemyTemplate, getEnemyTemplate, updateEnemyTemplate } from "@/features/enemies/application/enemy-service";
import { AppError } from "@/shared/errors/app-error";

export const instant = false;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await connection();
    const { id } = await context.params;
    return NextResponse.json({ enemy: await getEnemyTemplate(id) });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    return NextResponse.json({ message: "Enemy template is unavailable." }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await connection();
    const { id } = await context.params;
    return NextResponse.json({ enemy: await updateEnemyTemplate(id, await request.json()) });
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ message: error.issues[0]?.message ?? "Invalid enemy template." }, { status: 400 });
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    return NextResponse.json({ message: "Enemy template update failed." }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await connection();
    const { id } = await context.params;
    return NextResponse.json({ enemy: await deactivateEnemyTemplate(id) });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    return NextResponse.json({ message: "Enemy template deactivation failed." }, { status: 500 });
  }
}
