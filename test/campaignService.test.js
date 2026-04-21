const fs = require("fs");
const os = require("os");
const path = require("path");
const { CampaignStore } = require("../src/lib/campaignStore");
const { CampaignService } = require("../src/services/campaignService");
const { getNextRunAt } = require("../src/lib/gmailBatchPolicy");

function createTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "campaign-service-test-"));
}

describe("campaignService", () => {
  const tempDirs = [];

  afterEach(() => {
    while (tempDirs.length) {
      const dir = tempDirs.pop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("creates a campaign from preview payload and schedules only today's subset", () => {
    const baseDir = createTempDir();
    tempDirs.push(baseDir);

    const store = new CampaignStore(baseDir);
    const service = new CampaignService({ campaignStore: store });

    const campaign = service.createFromPreview({
      subject: "Promo",
      body: "Body",
      sendMode: "auto-batch",
      recipients: Array.from({ length: 100 }, (_, index) => ({
        email: `user${index}@example.com`,
      })),
      attachments: [],
      batch: {
        todayPlannedCount: 80,
        nextRunAt: "2026-04-21T01:00:00.000Z",
      },
    });

    expect(campaign.recipients.filter((item) => item.status === "scheduled")).toHaveLength(80);
    expect(campaign.recipients.filter((item) => item.status === "queued")).toHaveLength(20);
    expect(campaign.todayPlannedCount).toBe(80);
  });

  it("sanitizes todayPlannedCount to the actual scheduled recipient count", () => {
    const baseDir = createTempDir();
    tempDirs.push(baseDir);

    const store = new CampaignStore(baseDir);
    const service = new CampaignService({ campaignStore: store });

    const campaign = service.createFromPreview({
      subject: "Promo",
      body: "Body",
      sendMode: "auto-batch",
      recipients: [
        { email: "a@example.com" },
        { email: "b@example.com" },
        { email: "c@example.com" },
      ],
      attachments: [],
      batch: {
        todayPlannedCount: 99,
        nextRunAt: "2026-04-21T01:00:00.000Z",
      },
    });

    expect(campaign.todayPlannedCount).toBe(3);
    expect(campaign.recipients.filter((item) => item.status === "scheduled")).toHaveLength(3);
  });

  it("returns sent/failed/remaining/today counts", () => {
    const baseDir = createTempDir();
    tempDirs.push(baseDir);

    const store = new CampaignStore(baseDir);
    const service = new CampaignService({ campaignStore: store });

    const campaign = store.create({
      subject: "Promo",
      body: "Body",
      sendMode: "auto-batch",
      todayPlannedCount: 2,
      nextRunAt: "2026-04-21T01:00:00.000Z",
      recipients: [
        { email: "a@example.com" },
        { email: "b@example.com" },
        { email: "c@example.com" },
        { email: "d@example.com" },
      ],
    });

    store.updateManyRecipients(campaign.id, ["a@example.com", "b@example.com"], {
      status: "scheduled",
    });
    store.updateRecipient(campaign.id, "a@example.com", { status: "sent" });
    store.updateRecipient(campaign.id, "b@example.com", { status: "failed" });

    const summary = service.getSummary(campaign.id);

    expect(summary.sentCount).toBe(1);
    expect(summary.failedCount).toBe(1);
    expect(summary.remainingCount).toBe(2);
    expect(summary.todayCount).toBe(0);
  });

  it("lists due campaigns including invalid nextRunAt as due to avoid stuck state", () => {
    const baseDir = createTempDir();
    tempDirs.push(baseDir);

    const store = new CampaignStore(baseDir);
    const service = new CampaignService({ campaignStore: store });
    const now = new Date("2026-04-21T01:00:00.000Z");

    const dueCampaign = store.create({
      subject: "Due",
      body: "Body",
      sendMode: "auto-batch",
      todayPlannedCount: 1,
      nextRunAt: "2026-04-21T00:00:00.000Z",
      recipients: [{ email: "due@example.com" }],
    });
    const futureCampaign = store.create({
      subject: "Future",
      body: "Body",
      sendMode: "auto-batch",
      todayPlannedCount: 1,
      nextRunAt: "2026-04-22T00:00:00.000Z",
      recipients: [{ email: "future@example.com" }],
    });
    const invalidCampaign = store.create({
      subject: "Invalid",
      body: "Body",
      sendMode: "auto-batch",
      todayPlannedCount: 1,
      nextRunAt: "not-a-date",
      recipients: [{ email: "invalid@example.com" }],
    });
    const doneCampaign = store.create({
      subject: "Done",
      body: "Body",
      sendMode: "auto-batch",
      todayPlannedCount: 1,
      nextRunAt: "2026-04-20T00:00:00.000Z",
      recipients: [{ email: "done@example.com" }],
    });
    store.updateCampaign(doneCampaign.id, { status: "done" });

    const dueIds = service.listDueCampaigns(now).map((item) => item.id);

    expect(dueIds).toContain(dueCampaign.id);
    expect(dueIds).toContain(invalidCampaign.id);
    expect(dueIds).not.toContain(futureCampaign.id);
    expect(dueIds).not.toContain(doneCampaign.id);
  });

  it("records recipient result as sent or failed with proper fields", () => {
    const baseDir = createTempDir();
    tempDirs.push(baseDir);

    const store = new CampaignStore(baseDir);
    const service = new CampaignService({ campaignStore: store });
    const campaign = store.create({
      subject: "Promo",
      body: "Body",
      sendMode: "auto-batch",
      todayPlannedCount: 2,
      nextRunAt: "2026-04-21T01:00:00.000Z",
      recipients: [{ email: "a@example.com" }, { email: "b@example.com" }],
    });

    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-04-21T05:00:00.000Z"));

      service.recordRecipientResult(campaign.id, {
        email: "a@example.com",
        success: true,
      });
      service.recordRecipientResult(campaign.id, {
        email: "b@example.com",
        success: false,
        error: "SMTP timeout",
      });
    } finally {
      vi.useRealTimers();
    }

    const saved = store.get(campaign.id);
    const sent = saved.recipients.find((item) => item.email === "a@example.com");
    const failed = saved.recipients.find((item) => item.email === "b@example.com");

    expect(sent.status).toBe("sent");
    expect(sent.sentAt).toBe("2026-04-21T05:00:00.000Z");
    expect(sent.error).toBe("");

    expect(failed.status).toBe("failed");
    expect(failed.sentAt).toBeNull();
    expect(failed.error).toBe("SMTP timeout");
  });

  it("prepareNextRun schedules next queued batch and updates nextRunAt", () => {
    const baseDir = createTempDir();
    tempDirs.push(baseDir);

    const store = new CampaignStore(baseDir);
    const service = new CampaignService({ campaignStore: store });
    const now = new Date("2026-04-21T08:30:00.000Z");

    const campaign = store.create({
      subject: "Promo",
      body: "Body",
      sendMode: "auto-batch",
      todayPlannedCount: 1,
      nextRunAt: "2026-04-21T01:00:00.000Z",
      recipients: [
        { email: "a@example.com" },
        { email: "b@example.com" },
        { email: "c@example.com" },
      ],
    });

    store.updateRecipient(campaign.id, "a@example.com", { status: "sent" });

    const updated = service.prepareNextRun(campaign.id, now);
    const scheduled = updated.recipients.filter((item) => item.status === "scheduled");

    expect(updated.status).toBe("scheduled");
    expect(updated.nextRunAt).toBe(getNextRunAt(now).toISOString());
    expect(scheduled).toHaveLength(2);
    expect(scheduled.map((item) => item.email)).toEqual(["b@example.com", "c@example.com"]);
  });

  it("prepareNextRun marks campaign done when no queued recipients remain", () => {
    const baseDir = createTempDir();
    tempDirs.push(baseDir);

    const store = new CampaignStore(baseDir);
    const service = new CampaignService({ campaignStore: store });

    const campaign = store.create({
      subject: "Promo",
      body: "Body",
      sendMode: "auto-batch",
      todayPlannedCount: 2,
      nextRunAt: "2026-04-21T01:00:00.000Z",
      recipients: [{ email: "a@example.com" }, { email: "b@example.com" }],
    });

    store.updateRecipient(campaign.id, "a@example.com", { status: "sent" });
    store.updateRecipient(campaign.id, "b@example.com", { status: "failed" });

    const updated = service.prepareNextRun(campaign.id, new Date("2026-04-21T08:30:00.000Z"));

    expect(updated.status).toBe("done");
    expect(updated.nextRunAt).toBeNull();
  });
});
