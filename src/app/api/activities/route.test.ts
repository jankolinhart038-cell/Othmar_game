import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { AppError } from "@/shared/errors/app-error";
import { POST } from "./route";
import { cancelQueuedActivity, getActivityState } from "@/features/activities/application/activity-service";

vi.mock("next/server", () => ({
  connection: vi.fn(async () => undefined),
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
}));

vi.mock("@/features/activities/application/activity-service", () => ({
  acceptQuestActivity: vi.fn(),
  cancelQueuedActivity: vi.fn(),
  claimQuestActivity: vi.fn(),
  claimStoredActivityRewards: vi.fn(),
  getActivityReport: vi.fn(),
  getActivityState: vi.fn(),
  getAvailableActivities: vi.fn(),
  getHealingThreshold: vi.fn(),
  getLocations: vi.fn(),
  reorderActivityQueue: vi.fn(),
  retryExpeditionActivity: vi.fn(),
  resolveDueActivities: vi.fn(),
  scheduleActivity: vi.fn(),
  updateHealingThreshold: vi.fn(),
}));

const cancelMock = vi.mocked(cancelQueuedActivity);
const getActivityStateMock = vi.mocked(getActivityState);

function post(body: Record<string, unknown>) {
  return POST(new Request("http://127.0.0.1/api/activities", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

describe("POST /api/activities cancel action", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("passes the cancel schema object to cancelQueuedActivity and returns the separate log and scheduled state", async () => {
    const state = {
      log: [{ id: "active-entry", status: "ACTIVE", position: 0 }],
      scheduled: [{ id: "remaining-entry", status: "QUEUED", position: 1 }],
    };
    cancelMock.mockResolvedValue(undefined as never);
    getActivityStateMock.mockResolvedValue(state as never);

    const response = await post({ action: "cancel", entryId: "queue-entry-1" });

    expect(cancelMock).toHaveBeenCalledTimes(1);
    expect(cancelMock).toHaveBeenCalledWith({ entryId: "queue-entry-1" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(state);
  });

  it("propagates active-activity conflicts as 409 without calling the service with a bare id", async () => {
    cancelMock.mockRejectedValue(new AppError("Only queued activities can be cancelled.", "ACTIVE_ACTIVITY", 409));

    const response = await post({ action: "cancel", entryId: "active-entry" });

    expect(cancelMock).toHaveBeenCalledWith({ entryId: "active-entry" });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ message: "Only queued activities can be cancelled." });
  });

  it("surfaces schema validation errors for cancel requests without an entryId", async () => {
    cancelMock.mockRejectedValue(new ZodError([{
      code: "invalid_type",
      expected: "string",
      received: "undefined",
      path: ["entryId"],
      message: "Required",
    }]));

    const response = await post({ action: "cancel" });

    expect(cancelMock).toHaveBeenCalledWith({ entryId: undefined });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ message: "Required" });
  });
});
