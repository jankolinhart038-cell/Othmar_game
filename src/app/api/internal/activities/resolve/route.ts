import { timingSafeEqual } from "node:crypto";
import { NextResponse, connection } from "next/server";
import { resolveScheduledActivities } from "@/features/activities/application/activity-service";

export const instant = false;

function hasValidCronAuthorization(request: Request, secret: string) {
  const received = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const receivedBytes = Buffer.from(received);
  const expectedBytes = Buffer.from(expected);
  return receivedBytes.length === expectedBytes.length && timingSafeEqual(receivedBytes, expectedBytes);
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ message: "Scheduled activity processing is not configured." }, { status: 503 });
  }
  if (!hasValidCronAuthorization(request, secret)) {
    return NextResponse.json({ message: "Unauthorized." }, { status: 401 });
  }

  await connection();
  try {
    return NextResponse.json(await resolveScheduledActivities());
  } catch (error) {
    console.error(error);
    return NextResponse.json({ message: "Scheduled activity processing failed." }, { status: 500 });
  }
}
