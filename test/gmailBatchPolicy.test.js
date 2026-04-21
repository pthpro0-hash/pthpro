const {
  RECOMMENDED_DAILY_COUNT,
  getRecommendedDailyCount,
  computeTodayPlannedCount,
  getNextRunAt,
} = require("../src/lib/gmailBatchPolicy");

describe("gmailBatchPolicy", () => {
  it("recommended count is 80", () => {
    expect(RECOMMENDED_DAILY_COUNT).toBe(80);
    expect(getRecommendedDailyCount()).toBe(80);
  });

  it("caps by remaining count", () => {
    expect(computeTodayPlannedCount({ remainingCount: 120 })).toBe(80);
    expect(computeTodayPlannedCount({ remainingCount: 25 })).toBe(25);
  });

  it("handles invalid remainingCount inputs safely", () => {
    expect(computeTodayPlannedCount()).toBe(0);
    expect(computeTodayPlannedCount({})).toBe(0);
    expect(computeTodayPlannedCount({ remainingCount: "25" })).toBe(0);
    expect(computeTodayPlannedCount({ remainingCount: Number.NaN })).toBe(0);
    expect(computeTodayPlannedCount({ remainingCount: -5 })).toBe(0);
  });

  it("input 2026-04-20T08:30:00.000Z returns 2026-04-21T01:00:00.000Z", () => {
    const input = new Date("2026-04-20T08:30:00.000Z");

    expect(getNextRunAt(input).toISOString()).toBe("2026-04-21T01:00:00.000Z");
  });

  it("keeps next-run at next-day 10:00 KST around the 10:00 KST boundary", () => {
    const justBeforeBoundary = new Date("2026-04-20T00:59:59.999Z");
    const atBoundary = new Date("2026-04-20T01:00:00.000Z");

    expect(getNextRunAt(justBeforeBoundary).toISOString()).toBe("2026-04-21T01:00:00.000Z");
    expect(getNextRunAt(atBoundary).toISOString()).toBe("2026-04-21T01:00:00.000Z");
  });
});
