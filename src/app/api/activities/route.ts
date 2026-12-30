import { NextResponse, connection } from "next/server";
import { ZodError } from "zod";
import {
  acceptQuestActivity,
  cancelQueuedActivity,
  claimQuestActivity,
  getActivityState,
  getActivityReport,
  getAvailableActivities,
  getHealingThreshold,
  getLocations,
  reorderActivityQueue,
  retryExpeditionActivity,
  resolveDueActivities,
  scheduleActivity,
  updateHealingThreshold,
  claimStoredActivityRewards,
  refreshExpeditionEnergyAction,
  skipExpeditionEncounterCooldown,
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
    await resolveDueActivities();
    return NextResponse.json({
      locations: await getLocations(),
      available: await getAvailableActivities(),
      ...await getActivityState(),
      healingThreshold: await getHealingThreshold(),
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
      await scheduleActivity(body);
      return NextResponse.json(await getActivityState());
    }
    if (body.action === "retry") {
      await retryExpeditionActivity(body);
      return NextResponse.json(await getActivityState());
    }
    if (body.action === "cancel") {
      await cancelQueuedActivity({ entryId: body.entryId });
      return NextResponse.json(await getActivityState());
    }
    if (body.action === "reorder") {
      await reorderActivityQueue(body);
      return NextResponse.json(await getActivityState());
    }
    if (body.action === "resolve") {
      await resolveDueActivities();
      return NextResponse.json(await getActivityState());
    }
    if (body.action === "healing") {
      return NextResponse.json({ healing: await updateHealingThreshold(body) });
    }
    if (body.action === "refreshEnergy") {
      await refreshExpeditionEnergyAction(body);
      return NextResponse.json(await getActivityState());
    }
    if (body.action === "skipCooldown") {
      return NextResponse.json({
        skip: await skipExpeditionEncounterCooldown(body),
        ...await getActivityState(),
      });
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
