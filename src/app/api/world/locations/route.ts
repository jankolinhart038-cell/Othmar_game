import { NextResponse } from "next/server";
import { getWorldLocations } from "@/features/world/application/world-location-service";
import { AppError } from "@/shared/errors/app-error";

export const instant = false;

export async function GET() {
  try {
    return NextResponse.json({ locations: await getWorldLocations() });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "World locations could not be loaded." }, { status: 500 });
  }
}
