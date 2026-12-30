import { NextResponse } from "next/server";
import { sellItem, sellItems } from "@/features/items/application/item-service";
import { AppError } from "@/shared/errors/app-error";
import { ZodError } from "zod";

export const instant = false;

export async function POST(request: Request) {
  try {
    const body = await request.json() as Record<string, unknown>;
    const headerOperationId = request.headers.get("Idempotency-Key");
    const bodyOperationId = typeof body.operationId === "string" ? body.operationId : undefined;
    if (headerOperationId && bodyOperationId && headerOperationId !== bodyOperationId) {
      return NextResponse.json({ code: "OPERATION_CONFLICT", message: "Operation key conflicts with request parameters." }, { status: 409 });
    }
    const operationId = headerOperationId ?? bodyOperationId;
    if (!operationId) return NextResponse.json({ message: "Operation id is required." }, { status: 400 });
    const inventory = Array.isArray(body.itemInstanceIds)
      ? await sellItems({ ...body, operationId })
      : await sellItem({ ...body, operationId });
    return NextResponse.json({ inventory });
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ message: "Invalid sale request." }, { status: 400 });
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Sale failed." }, { status: 500 });
  }
}
