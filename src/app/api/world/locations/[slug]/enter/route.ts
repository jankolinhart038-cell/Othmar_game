import { NextResponse } from "next/server";
import { getWorldLocation, recordLocationVisit } from "@/features/world/application/world-location-service";
import { AppError } from "@/shared/errors/app-error";

export const instant = false;

export async function POST(_request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const location = await getWorldLocation(slug);
    if (!location.unlocked) {
      return NextResponse.json(
        { message: "This location is locked.", requirements: location.requirementStatus },
        { status: 403 },
      );
    }
    await recordLocationVisit(location.id);
    return NextResponse.json({
      slug: location.id,
      navigationType: location.navigationType,
      destination: location.featureDestination ?? `/world/${location.id}`,
    });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Location entry could not be validated." }, { status: 500 });
  }
}
