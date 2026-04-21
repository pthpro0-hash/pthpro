const RECOMMENDED_DAILY_COUNT = 80;
const KST_OFFSET_HOURS = 9;

function getRecommendedDailyCount() {
  return RECOMMENDED_DAILY_COUNT;
}

function computeTodayPlannedCount(input = {}) {
  const { remainingCount } = input || {};
  const safeRemainingCount = Number.isFinite(remainingCount) ? remainingCount : 0;
  const clampedRemainingCount = Math.max(0, safeRemainingCount);

  return Math.min(clampedRemainingCount, RECOMMENDED_DAILY_COUNT);
}

function getNextRunAt(now = new Date()) {
  const kstNow = new Date(now.getTime() + KST_OFFSET_HOURS * 60 * 60 * 1000);
  const year = kstNow.getUTCFullYear();
  const month = kstNow.getUTCMonth();
  const day = kstNow.getUTCDate();

  return new Date(Date.UTC(year, month, day + 1, 1, 0, 0, 0));
}

module.exports = {
  RECOMMENDED_DAILY_COUNT,
  getRecommendedDailyCount,
  computeTodayPlannedCount,
  getNextRunAt,
};
