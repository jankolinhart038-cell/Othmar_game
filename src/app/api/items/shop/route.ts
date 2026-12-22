import { NextResponse } from "next/server";
import { buyItem, getShop } from "@/features/items/application/item-service";
import { AppError } from "@/shared/errors/app-error";
import { ZodError } from "zod";

export const instant = false;

export async function GET() {
  try {
    return NextResponse.json({ shop: await getShop() });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    return NextResponse.json({ message: "Shop is unavailable." }, { status: 500 });
  }
}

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
    return NextResponse.json({ inventory: await buyItem({ ...body, operationId }) });
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ message: "Invalid shop request." }, { status: 400 });
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Purchase failed." }, { status: 500 });
  }
}
