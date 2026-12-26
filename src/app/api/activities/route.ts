import { NextResponse, connection } from "next/server";
import { ZodError } from "zod";
import {
  acceptQuestActivity,
  cancelQueuedActivity,
  claimQuestActivity,
  getActivityReport,
  getAvailableActivities,
  getLocations,
  reorderActivityQueue,
  retryExpeditionActivity,
  resolveDueActivities,
  scheduleActivity,
  updateHealingThreshold,
  claimStoredActivityRewards,
} from "@/features/activities/application/activity-service";
import { AppError } from "@/shared/errors/app-error";

export const instant = false;

export async function GET(request: Request) {
  try {
    await connection();
    const url = new URL(request.url);
    if (url.searchParams.has("report")) {
      return NextResponse.json({ report: await getActivityReport(url.searchParams.get("report")!) });
    }
    return NextResponse.json({
      locations: await getLocations(),
      available: await getAvailableActivities(),
      queue: await resolveDueActivities(),
    });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Activity data is unavailable." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await connection();
    const body = await request.json() as { action: string; entryId?: string; activityId?: string } & Record<string, unknown>;
    if (body.action === "schedule") {
      return NextResponse.json({ queue: await scheduleActivity(body) });
    }
    if (body.action === "retry") {
      return NextResponse.json({ queue: await retryExpeditionActivity(body) });
    }
    if (body.action === "cancel") {
      return NextResponse.json({ queue: await cancelQueuedActivity(body.entryId!) });
    }
    if (body.action === "reorder") {
      return NextResponse.json({ queue: await reorderActivityQueue(body) });
    }
    if (body.action === "resolve") {
      return NextResponse.json({ queue: await resolveDueActivities() });
    }
    if (body.action === "healing") {
      return NextResponse.json({ healing: await updateHealingThreshold(body) });
    }
    if (body.action === "claim") {
      return NextResponse.json({ reward: await claimStoredActivityRewards(body.activityId!) });
    }
    if (body.action === "acceptQuest") {
      return NextResponse.json({ quests: await acceptQuestActivity(body) });
    }
    if (body.action === "claimQuest") {
      return NextResponse.json({ reward: await claimQuestActivity(body) });
    }
    return NextResponse.json({ message: "Unknown activity action." }, { status: 400 });
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ message: error.issues[0]?.message ?? "Invalid activity request." }, { status: 400 });
    if (error instanceof AppError) return NextResponse.json({ message: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ message: "Activity action failed." }, { status: 500 });
  }
}
