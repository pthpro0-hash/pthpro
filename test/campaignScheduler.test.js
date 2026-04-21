const fs = require("fs");
const os = require("os");
const path = require("path");
const { CampaignStore } = require("../src/lib/campaignStore");
const { CampaignService } = require("../src/services/campaignService");
const {
  runDueCampaignsOnce,
  startCampaignScheduler,
} = require("../src/services/campaignScheduler");
const { sendSequentialSubset } = require("../src/services/mailer");

function createTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "campaign-scheduler-test-"));
}

describe("campaignScheduler", () => {
  const tempDirs = [];

  afterEach(() => {
    while (tempDirs.length) {
      const dir = tempDirs.pop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("sends only scheduled recipients, keeps queued recipients for later, and updates send results", async () => {
    const baseDir = createTempDir();
    tempDirs.push(baseDir);

    const campaignStore = new CampaignStore(baseDir);
    const campaignService = new CampaignService({ campaignStore });

    const recipients = Array.from({ length: 84 }, (_, index) => ({
      email: `user${index + 1}@example.com`,
    }));

    const campaign = campaignStore.create({
      subject: "Promo",
      body: "Body",
      sendMode: "auto-batch",
      todayPlannedCount: 2,
      nextRunAt: null,
      recipients,
    });

    campaignStore.updateManyRecipients(
      campaign.id,
      ["user1@example.com", "user2@example.com"],
      { status: "scheduled" }
    );

    const sentEmailBatches = [];
    await runDueCampaignsOnce({
      now: new Date("2026-04-21T00:00:00.000Z"),
      campaignService,
      sendRecipients: async ({ recipients: scheduledRecipients, onResult }) => {
        sentEmailBatches.push(scheduledRecipients.map((recipient) => recipient.email));

        onResult({ email: "user1@example.com", success: true });
        onResult({ email: "user2@example.com", success: false, error: "SMTP timeout" });
      },
    });

    expect(sentEmailBatches).toEqual([["user1@example.com", "user2@example.com"]]);

    const saved = campaignStore.get(campaign.id);
    const user1 = saved.recipients.find((recipient) => recipient.email === "user1@example.com");
    const user2 = saved.recipients.find((recipient) => recipient.email === "user2@example.com");
    const queuedCount = saved.recipients.filter((recipient) => recipient.status === "queued").length;
    const scheduledCount = saved.recipients.filter(
      (recipient) => recipient.status === "scheduled"
    ).length;

    expect(user1.status).toBe("sent");
    expect(user2.status).toBe("failed");
    expect(queuedCount).toBe(2);
    expect(scheduledCount).toBe(80);
  });

  it("persists attachments on campaign creation and uses them in scheduler send path", async () => {
    const baseDir = createTempDir();
    tempDirs.push(baseDir);

    const campaignStore = new CampaignStore(baseDir);
    const campaignService = new CampaignService({ campaignStore });
    const attachmentPath = path.join(baseDir, "promo.txt");
    fs.writeFileSync(attachmentPath, "promo");

    const created = campaignService.createFromPreview({
      subject: "Promo",
      body: "Body",
      sendMode: "auto-batch",
      recipients: [{ email: "user1@example.com" }, { email: "user2@example.com" }],
      attachments: [{ storedPath: attachmentPath, originalName: "promo.txt" }],
      batch: {
        todayPlannedCount: 1,
        nextRunAt: "2026-04-21T01:00:00.000Z",
      },
    });

    const persisted = campaignStore.get(created.id);
    expect(persisted.attachments).toEqual([
      { storedPath: attachmentPath, originalName: "promo.txt" },
    ]);

    const transporter = {
      sendMail: vi.fn().mockResolvedValue({ messageId: "m-1" }),
    };

    await runDueCampaignsOnce({
      now: new Date("2026-04-21T00:00:00.000Z"),
      campaignService,
      sendRecipients: async ({ campaign, recipients, onResult }) => {
        await sendSequentialSubset({
          transporter,
          smtpFrom: "from@example.com",
          preview: campaign,
          recipients,
          onResult,
        });
      },
    });

    expect(transporter.sendMail).toHaveBeenCalledTimes(1);
    expect(transporter.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        attachments: [{ path: attachmentPath, filename: "promo.txt" }],
      })
    );
  });

  it("swallows scheduler cycle rejections and logs errors", async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const runOnce = vi.fn().mockRejectedValue(new Error("boom"));
      const scheduler = startCampaignScheduler({
        intervalMs: 10,
        runOnce,
      });

      await vi.advanceTimersByTimeAsync(30);
      scheduler.stop();

      expect(runOnce).toHaveBeenCalled();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "Campaign scheduler cycle failed:",
        expect.any(Error)
      );
    } finally {
      consoleErrorSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("marks only still-scheduled recipients as failed when send throws after partial success", async () => {
    const baseDir = createTempDir();
    tempDirs.push(baseDir);

    const campaignStore = new CampaignStore(baseDir);
    const campaignService = new CampaignService({ campaignStore });

    const campaign = campaignStore.create({
      subject: "Promo",
      body: "Body",
      sendMode: "auto-batch",
      todayPlannedCount: 3,
      nextRunAt: null,
      recipients: [
        { email: "user1@example.com" },
        { email: "user2@example.com" },
        { email: "user3@example.com" },
      ],
    });

    campaignStore.updateManyRecipients(
      campaign.id,
      ["user1@example.com", "user2@example.com", "user3@example.com"],
      { status: "scheduled" }
    );

    await runDueCampaignsOnce({
      now: new Date("2026-04-21T00:00:00.000Z"),
      campaignService,
      sendRecipients: async ({ onResult }) => {
        onResult({ email: "user1@example.com", success: true });
        throw new Error("smtp disconnected");
      },
    });

    const saved = campaignStore.get(campaign.id);
    const user1 = saved.recipients.find((recipient) => recipient.email === "user1@example.com");
    const user2 = saved.recipients.find((recipient) => recipient.email === "user2@example.com");
    const user3 = saved.recipients.find((recipient) => recipient.email === "user3@example.com");

    expect(user1.status).toBe("sent");
    expect(user1.error).toBe("");
    expect(user2.status).toBe("failed");
    expect(user2.error).toBe("smtp disconnected");
    expect(user3.status).toBe("failed");
    expect(user3.error).toBe("smtp disconnected");
  });

  it("continues sending when sendSequentialSubset onResult callback throws", async () => {
    const transporter = {
      sendMail: vi.fn().mockResolvedValue({}),
    };

    await expect(
      sendSequentialSubset({
        transporter,
        smtpFrom: "from@example.com",
        preview: {
          subject: "Notice",
          body: "Body",
          attachments: [],
        },
        recipients: [{ email: "a@example.com" }, { email: "b@example.com" }],
        onResult: () => {
          throw new Error("observer failed");
        },
      })
    ).resolves.toBeUndefined();

    expect(transporter.sendMail).toHaveBeenCalledTimes(2);
  });
});
