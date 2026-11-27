import { describe, expect, it, vi } from "vitest";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/db", () => ({ pool: { query } }));

import {
  Activity,
  activityNote,
  observe,
  type ActivityEvent,
} from "@/lib/agent/activity";

describe("activity recording", () => {
  it("records overlapping child operations and bounds retained data", async () => {
    query.mockResolvedValue({ rows: [] });
    const trace = new Activity("chat");
    let completeDatabaseRead: () => void = () => {};
    const databaseRead = new Promise<void>((resolve) => {
      completeDatabaseRead = resolve;
    });
    await trace.run(() =>
      observe("agent", "support", async () => {
        const first = observe("db", "published_incident", () => databaseRead, {
          summarise: () => ({
            incidentIds: [4, -1],
            sourceIds: ["safe-id", "private sample text"],
          }),
        });
        await observe("tool", "get_active_incidents", () => 2);
        completeDatabaseRead();
        await first;
        for (let index = 0; index < 65; index++)
          activityNote("fallback", "rules_classification");
      })
    );
    await trace.finish("completed");
    const writes = query.mock.calls.filter(([sql]) =>
      sql.includes("INSERT INTO agent_activity")
    );
    const events: ActivityEvent[] = JSON.parse(writes.at(-1)![1][5]);
    expect(events).toHaveLength(64);
    expect(events[1].parent).toBe(events[0].id);
    expect(events[2].parent).toBe(events[0].id);
    expect(events[2].startedAt <= events[1].endedAt!).toBe(true);
    expect(events[1]).toMatchObject({
      incidentIds: [4],
      sourceIds: ["safe-id"],
    });
    const prune = query.mock.calls.find(([sql]) =>
      sql.includes("DELETE FROM agent_activity")
    );
    expect(prune?.[0]).toContain("interval '14 days'");
    expect(prune?.[1]).toEqual([1200]);
  });

  it("preserves the operation result and errors when trace storage fails", async () => {
    query.mockRejectedValue(new Error("unavailable"));
    const trace = new Activity("chat");
    await expect(
      trace.run(() => observe("tool", "plan_journey", () => 42))
    ).resolves.toBe(42);
    await expect(
      trace.run(() =>
        observe("tool", "plan_journey", () => {
          throw new Error("route error");
        })
      )
    ).rejects.toThrow("route error");
    await expect(trace.finish("failed")).resolves.toBeUndefined();
  });
});
