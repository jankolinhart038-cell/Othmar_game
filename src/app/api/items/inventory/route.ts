import { NextResponse } from "next/server";
import { getInventory, getTemporaryStorageItems, getItemNotifications, expandInventory, useItem as consumeItemService } from "@/features/items/application/item-service";
import { AppError } from "@/shared/errors/app-error";

export const instant = false;

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    if (url.searchParams.get("tab") === "temporary") {
      return NextResponse.json({ temporary: await getTemporaryStorageItems() });
    }

    if (url.searchParams.get("tab") === "notifications") {
      return NextResponse.json({ notifications: await getItemNotifications() });
    }

    return NextResponse.json({ inventory: await getInventory() });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Inventory is temporarily unavailable." }, { status: 500 });
  }

}

export async function POST(request: Request) {
  try {
    return NextResponse.json({ inventory: await expandInventory(await request.json()) });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Inventory expansion failed." }, { status: 500 });
  }

}

export async function PUT(request: Request) {
  try {
    return NextResponse.json(await consumeItemService(await request.json()));
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Item use failed." }, { status: 500 });
  }
}
