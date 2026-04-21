const fs = require("fs");
const os = require("os");
const path = require("path");
const { CampaignStore } = require("../src/lib/campaignStore");

function createTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "campaign-store-test-"));
}

describe("campaignStore", () => {
  const tempDirs = [];

  afterEach(() => {
    while (tempDirs.length) {
      const dir = tempDirs.pop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("creates a campaign with queued recipients and persists to disk", () => {
    const baseDir = createTempDir();
    tempDirs.push(baseDir);
    const store = new CampaignStore(baseDir);

    const created = store.create({
      subject: "Subject",
      body: "Body",
      sendMode: "manual",
      todayPlannedCount: 2,
      nextRunAt: "2026-04-20T10:00:00.000Z",
      recipients: [{ email: "a@example.com" }, { email: "b@example.com" }],
    });

    expect(created.id).toBeTruthy();
    expect(created.recipients).toEqual([
      { email: "a@example.com", status: "queued", sentAt: null, error: "" },
      { email: "b@example.com", status: "queued", sentAt: null, error: "" },
    ]);

    const filePath = path.join(baseDir, "campaigns.json");
    expect(fs.existsSync(filePath)).toBe(true);

    const reloaded = new CampaignStore(baseDir);
    expect(reloaded.get(created.id)).toEqual(created);
  });

  it("updates recipient states without losing previous results", () => {
    const baseDir = createTempDir();
    tempDirs.push(baseDir);
    const store = new CampaignStore(baseDir);

    const campaign = store.create({
      subject: "Subject",
      body: "Body",
      sendMode: "manual",
      todayPlannedCount: 2,
      nextRunAt: null,
      recipients: [{ email: "a@example.com" }, { email: "b@example.com" }],
    });

    store.updateRecipient(campaign.id, "a@example.com", {
      status: "sent",
      sentAt: "2026-04-20T10:01:00.000Z",
    });
    store.updateRecipient(campaign.id, "b@example.com", {
      status: "failed",
      error: "SMTP timeout",
    });

    const updated = store.get(campaign.id);
    expect(updated.recipients).toEqual([
      {
        email: "a@example.com",
        status: "sent",
        sentAt: "2026-04-20T10:01:00.000Z",
        error: "",
      },
      {
        email: "b@example.com",
        status: "failed",
        sentAt: null,
        error: "SMTP timeout",
      },
    ]);
  });

  it("throws when campaigns.json contains non-array JSON", () => {
    const baseDir = createTempDir();
    tempDirs.push(baseDir);
    const store = new CampaignStore(baseDir);
    const filePath = path.join(baseDir, "campaigns.json");

    fs.mkdirSync(baseDir, { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify({ broken: true }));

    expect(() => store.readAll()).toThrow(/array/i);
  });

  it("does not rewrite or update timestamps when updateManyRecipients matches no emails", () => {
    const baseDir = createTempDir();
    tempDirs.push(baseDir);
    const store = new CampaignStore(baseDir);

    const campaign = store.create({
      subject: "Subject",
      body: "Body",
      sendMode: "manual",
      todayPlannedCount: 2,
      nextRunAt: null,
      recipients: [{ email: "a@example.com" }, { email: "b@example.com" }],
    });

    const initialUpdatedAt = campaign.updatedAt;
    const initialState = store.get(campaign.id);

    store.writeAll = () => {
      throw new Error("writeAll should not be called for no-op updates");
    };

    const result = store.updateManyRecipients(
      campaign.id,
      ["not-found@example.com"],
      { status: "sent" }
    );

    expect(result.updatedAt).toBe(initialUpdatedAt);
    expect(result).toEqual(initialState);
  });
});
