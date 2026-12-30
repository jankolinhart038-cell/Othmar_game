import { NextResponse } from "next/server";
import { readNotification } from "@/features/items/application/item-service";
import { AppError } from "@/shared/errors/app-error";

export async function POST(request: Request) {
  try {
    await readNotification(await request.json());
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Notification update failed." }, { status: 500 });
  }
}
