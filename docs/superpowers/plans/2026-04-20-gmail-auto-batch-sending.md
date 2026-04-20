# Gmail Auto Batch Sending Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend the existing local mail sender with a separate Gmail-only auto-batch send mode that sends a safe daily subset, persists campaign state across restarts, and continues remaining recipients on later days.

**Architecture:** Keep the current immediate-send flow unchanged and add a parallel campaign path. Persist multi-day campaign state in JSON files under `storage/`, compute safe daily slices with a Gmail batch policy, and run due work through a background scheduler that reuses the existing mailer delivery loop.

**Tech Stack:** Node.js, Express, EJS, Nodemailer, Vitest, Supertest, JSON file storage

---

Current note: this workspace is not a git repository right now. Commit steps below assume the project has been initialized with git. If it remains non-git during execution, skip only the commit commands and still complete the code and test steps.

## File Structure

### Existing files to modify

- `src/app.js`
  - Add send-mode-aware preview creation, auto-batch start route, campaign status routes, and dependency wiring for campaign services.
- `src/server.js`
  - Start the background campaign scheduler alongside the Express server.
- `src/services/previewBuilder.js`
  - Accept and validate send mode, and include campaign preview metadata used by the auto-batch confirmation screen.
- `src/services/mailer.js`
  - Add a recipient-subset send function so the scheduler can send only today's queued recipients.
- `views/index.ejs`
  - Add send mode selection in the compose form.
- `views/preview.ejs`
  - Split actions between immediate send and auto-batch confirmation/start.
- `views/job.ejs`
  - Keep as the immediate-send status page, no behavior change except optional link back to campaign list if needed.
- `README.md`
  - Document the new mode and the requirement that the app must keep running for scheduled daily sends.

### New files to create

- `src/lib/campaignStore.js`
  - File-backed storage for campaign metadata and per-recipient status.
- `src/lib/gmailBatchPolicy.js`
  - Conservative Gmail daily-limit recommendation and next-run calculations.
- `src/services/campaignService.js`
  - Create campaign records from preview payloads, schedule recipients, and expose status summaries.
- `src/services/campaignScheduler.js`
  - Poll for due campaigns and trigger delivery of the next batch.
- `views/campaign.ejs`
  - Lightweight operations page for auto-batch campaigns.
- `test/campaignStore.test.js`
  - Unit tests for JSON-backed campaign persistence and recipient-state updates.
- `test/gmailBatchPolicy.test.js`
  - Unit tests for batch sizing and next-run scheduling.
- `test/campaignService.test.js`
  - Unit tests for campaign creation and daily subset scheduling.
- `test/campaignScheduler.test.js`
  - Unit tests for due-campaign execution and failure handling.

## Task 1: Add Persistent Campaign Storage

**Files:**
- Create: `src/lib/campaignStore.js`
- Test: `test/campaignStore.test.js`

- [ ] **Step 1: Write the failing storage tests**

```js
const fs = require("fs");
const path = require("path");
const { CampaignStore } = require("../src/lib/campaignStore");

describe("campaignStore", () => {
  const storageDir = path.join(process.cwd(), "storage-test-campaigns");

  beforeEach(() => {
    fs.rmSync(storageDir, { recursive: true, force: true });
  });

  afterEach(() => {
    fs.rmSync(storageDir, { recursive: true, force: true });
  });

  it("creates a campaign with queued recipients and persists to disk", () => {
    const store = new CampaignStore(storageDir);
    const campaign = store.create({
      subject: "Promo",
      body: "Body",
      sendMode: "auto-batch",
      todayPlannedCount: 2,
      nextRunAt: "2026-04-21T01:00:00.000Z",
      recipients: [
        { email: "a@example.com", name: "A" },
        { email: "b@example.com", name: "B" },
      ],
    });

    const reloaded = new CampaignStore(storageDir).get(campaign.id);
    expect(reloaded.subject).toBe("Promo");
    expect(reloaded.recipients).toHaveLength(2);
    expect(reloaded.recipients.every((item) => item.status === "queued")).toBe(true);
  });

  it("updates recipient states without losing previous results", () => {
    const store = new CampaignStore(storageDir);
    const campaign = store.create({
      subject: "Promo",
      body: "Body",
      sendMode: "auto-batch",
      todayPlannedCount: 1,
      nextRunAt: "2026-04-21T01:00:00.000Z",
      recipients: [
        { email: "a@example.com", name: "A" },
        { email: "b@example.com", name: "B" },
      ],
    });

    store.updateRecipient(campaign.id, "a@example.com", {
      status: "sent",
      sentAt: "2026-04-20T01:00:00.000Z",
    });

    const saved = store.get(campaign.id);
    expect(saved.recipients.find((item) => item.email === "a@example.com").status).toBe("sent");
    expect(saved.recipients.find((item) => item.email === "b@example.com").status).toBe("queued");
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run test/campaignStore.test.js --pool=threads --maxWorkers=1 --globals`

Expected: FAIL with `Cannot find module '../src/lib/campaignStore'` or missing method errors.

- [ ] **Step 3: Write the minimal file-backed store**

```js
const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");

class CampaignStore {
  constructor(baseDir) {
    this.baseDir = baseDir;
    this.indexPath = path.join(baseDir, "campaigns.json");
    fs.mkdirSync(baseDir, { recursive: true });
    if (!fs.existsSync(this.indexPath)) {
      fs.writeFileSync(this.indexPath, "[]", "utf8");
    }
  }

  readAll() {
    return JSON.parse(fs.readFileSync(this.indexPath, "utf8"));
  }

  writeAll(items) {
    fs.writeFileSync(this.indexPath, JSON.stringify(items, null, 2), "utf8");
  }

  create({ subject, body, sendMode, todayPlannedCount, nextRunAt, recipients }) {
    const campaign = {
      id: uuidv4(),
      status: "scheduled",
      subject,
      body,
      sendMode,
      todayPlannedCount,
      nextRunAt,
      createdAt: new Date().toISOString(),
      recipients: recipients.map((recipient) => ({
        ...recipient,
        status: "queued",
        sentAt: null,
        error: "",
      })),
    };
    const items = this.readAll();
    items.push(campaign);
    this.writeAll(items);
    return campaign;
  }

  get(id) {
    return this.readAll().find((item) => item.id === id) || null;
  }

  updateRecipient(id, email, patch) {
    const items = this.readAll();
    const campaign = items.find((item) => item.id === id);
    if (!campaign) return null;
    const recipient = campaign.recipients.find((item) => item.email === email);
    if (!recipient) return null;
    Object.assign(recipient, patch);
    this.writeAll(items);
    return recipient;
  }

  updateCampaign(id, patch) {
    const items = this.readAll();
    const campaign = items.find((item) => item.id === id);
    if (!campaign) return null;
    Object.assign(campaign, patch);
    this.writeAll(items);
    return campaign;
  }
}

module.exports = { CampaignStore };
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run test/campaignStore.test.js --pool=threads --maxWorkers=1 --globals`

Expected: PASS with 2 tests passed.

- [ ] **Step 5: Commit**

```bash
git add src/lib/campaignStore.js test/campaignStore.test.js
git commit -m "feat: add persistent campaign storage"
```

## Task 2: Add Gmail Batch Policy and Scheduling Rules

**Files:**
- Create: `src/lib/gmailBatchPolicy.js`
- Test: `test/gmailBatchPolicy.test.js`

- [ ] **Step 1: Write the failing batch-policy tests**

```js
const {
  getRecommendedDailyCount,
  computeTodayPlannedCount,
  getNextRunAt,
} = require("../src/lib/gmailBatchPolicy");

describe("gmailBatchPolicy", () => {
  it("returns a conservative recommended count", () => {
    expect(getRecommendedDailyCount()).toBe(80);
  });

  it("caps today's plan by remaining recipient count", () => {
    expect(computeTodayPlannedCount({ remainingCount: 23 })).toBe(23);
    expect(computeTodayPlannedCount({ remainingCount: 120 })).toBe(80);
  });

  it("moves next run to 10:00 local time on the next day", () => {
    const nextRunAt = getNextRunAt(new Date("2026-04-20T08:30:00.000Z"));
    expect(nextRunAt).toBe("2026-04-21T01:00:00.000Z");
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run test/gmailBatchPolicy.test.js --pool=threads --maxWorkers=1 --globals`

Expected: FAIL with missing module or missing export errors.

- [ ] **Step 3: Implement the Gmail policy helpers**

```js
const RECOMMENDED_DAILY_COUNT = 80;

function getRecommendedDailyCount() {
  return RECOMMENDED_DAILY_COUNT;
}

function computeTodayPlannedCount({ remainingCount }) {
  return Math.min(remainingCount, getRecommendedDailyCount());
}

function getNextRunAt(now = new Date()) {
  const next = new Date(now);
  next.setUTCDate(next.getUTCDate() + 1);
  next.setUTCHours(1, 0, 0, 0);
  return next.toISOString();
}

module.exports = {
  RECOMMENDED_DAILY_COUNT,
  getRecommendedDailyCount,
  computeTodayPlannedCount,
  getNextRunAt,
};
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run test/gmailBatchPolicy.test.js --pool=threads --maxWorkers=1 --globals`

Expected: PASS with 3 tests passed.

- [ ] **Step 5: Commit**

```bash
git add src/lib/gmailBatchPolicy.js test/gmailBatchPolicy.test.js
git commit -m "feat: add gmail auto-batch policy"
```

## Task 3: Extend Preview Creation With Send Mode Metadata

**Files:**
- Modify: `src/services/previewBuilder.js`
- Modify: `views/index.ejs`
- Modify: `views/preview.ejs`
- Test: `test/previewBuilder.test.js`
- Test: `test/app.test.js`

- [ ] **Step 1: Add failing tests for send mode and preview metadata**

```js
const { buildPreviewPayload } = require("../src/services/previewBuilder");

it("includes auto-batch metadata when sendMode is auto-batch", () => {
  const preview = buildPreviewPayload({
    recipientsText: "a@example.com\nb@example.com",
    csvBuffer: null,
    subject: "Notice",
    body: "Content",
    sendMode: "auto-batch",
    uploadedAttachments: [],
    selectedLibraryAttachments: [],
  });

  expect(preview.sendMode).toBe("auto-batch");
  expect(preview.batch).toEqual({
    todayPlannedCount: 2,
    remainingAfterToday: 0,
  });
});
```

```js
it("renders send mode options on the index page", async () => {
  const app = createApp({
    storageDir: tempStorageDir,
    smtp: {},
  });

  const response = await request(app).get("/");
  expect(response.text).toMatch(/자동 분할 발송/);
  expect(response.text).toMatch(/즉시 발송/);
});
```

- [ ] **Step 2: Run the focused tests to verify they fail**

Run: `npx vitest run test/previewBuilder.test.js test/app.test.js --pool=threads --maxWorkers=1 --globals`

Expected: FAIL because `sendMode` and `batch` are absent from the preview payload and the index page lacks mode controls.

- [ ] **Step 3: Update preview building to carry mode-specific metadata**

```js
const {
  computeTodayPlannedCount,
  getNextRunAt,
} = require("../lib/gmailBatchPolicy");

function buildPreviewPayload({
  recipientsText,
  csvBuffer,
  subject,
  body,
  sendMode,
  uploadedAttachments,
  selectedLibraryAttachments,
}) {
  // existing validation remains

  const mode = sendMode === "auto-batch" ? "auto-batch" : "immediate";
  const todayPlannedCount =
    mode === "auto-batch"
      ? computeTodayPlannedCount({ remainingCount: recipientSet.recipients.length })
      : recipientSet.recipients.length;

  return {
    subject: String(subject).trim(),
    body: String(body).trim(),
    sendMode: mode,
    recipients: recipientSet.recipients,
    attachments,
    batch: mode === "auto-batch"
      ? {
          todayPlannedCount,
          remainingAfterToday: recipientSet.recipients.length - todayPlannedCount,
          nextRunAt: getNextRunAt(new Date()),
        }
      : null,
    stats: {
      inputCount: recipientSet.inputCount,
      uniqueCount: recipientSet.recipients.length,
      duplicateCount: recipientSet.duplicateCount,
      invalidCount: recipientSet.invalidCount,
    },
  };
}
```

- [ ] **Step 4: Update the compose and preview templates for mode-specific actions**

```html
<label>발송 모드</label>
<div class="mode-picker">
  <label><input type="radio" name="sendMode" value="immediate" checked> 즉시 발송</label>
  <label><input type="radio" name="sendMode" value="auto-batch"> 자동 분할 발송</label>
</div>
```

```html
<% if (preview.sendMode === "auto-batch") { %>
  <div class="stats">
    <p>오늘 발송 예정: <%= preview.batch.todayPlannedCount %></p>
    <p>남은 대기: <%= preview.batch.remainingAfterToday %></p>
    <p>다음 자동 발송: <%= preview.batch.nextRunAt %></p>
  </div>
  <button id="startCampaignButton">자동 분할 발송 시작</button>
<% } else { %>
  <button id="sendButton">최종 발송 시작</button>
<% } %>
```

- [ ] **Step 5: Run the focused tests to verify they pass**

Run: `npx vitest run test/previewBuilder.test.js test/app.test.js --pool=threads --maxWorkers=1 --globals`

Expected: PASS, including existing previewBuilder behavior and the new send-mode assertions.

- [ ] **Step 6: Commit**

```bash
git add src/services/previewBuilder.js views/index.ejs views/preview.ejs test/previewBuilder.test.js test/app.test.js
git commit -m "feat: add auto-batch preview mode"
```

## Task 4: Add Campaign Creation and Status Summary Service

**Files:**
- Create: `src/services/campaignService.js`
- Modify: `src/lib/campaignStore.js`
- Create: `test/campaignService.test.js`

- [ ] **Step 1: Write the failing service tests**

```js
const fs = require("fs");
const path = require("path");
const { CampaignStore } = require("../src/lib/campaignStore");
const { CampaignService } = require("../src/services/campaignService");

describe("campaignService", () => {
  const storageDir = path.join(process.cwd(), "storage-test-campaign-service");

  beforeEach(() => {
    fs.rmSync(storageDir, { recursive: true, force: true });
  });

  afterEach(() => {
    fs.rmSync(storageDir, { recursive: true, force: true });
  });

  it("creates a campaign from preview payload and schedules only today's subset", () => {
    const store = new CampaignStore(storageDir);
    const service = new CampaignService({ campaignStore: store });

    const campaign = service.createFromPreview({
      subject: "Promo",
      body: "Body",
      sendMode: "auto-batch",
      recipients: Array.from({ length: 100 }, (_, index) => ({
        email: `user${index}@example.com`,
        name: "",
      })),
      attachments: [],
      batch: {
        todayPlannedCount: 80,
        nextRunAt: "2026-04-21T01:00:00.000Z",
      },
    });

    expect(campaign.recipients.filter((item) => item.status === "scheduled")).toHaveLength(80);
    expect(campaign.recipients.filter((item) => item.status === "queued")).toHaveLength(20);
  });

  it("returns a summary focused on today, remaining, sent, and failed counts", () => {
    const store = new CampaignStore(storageDir);
    const service = new CampaignService({ campaignStore: store });
    const campaign = store.create({
      subject: "Promo",
      body: "Body",
      sendMode: "auto-batch",
      todayPlannedCount: 2,
      nextRunAt: "2026-04-21T01:00:00.000Z",
      recipients: [
        { email: "a@example.com", name: "A" },
        { email: "b@example.com", name: "B" },
      ],
    });

    store.updateRecipient(campaign.id, "a@example.com", { status: "sent" });
    const summary = service.getSummary(campaign.id);

    expect(summary.sentCount).toBe(1);
    expect(summary.remainingCount).toBe(1);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run test/campaignService.test.js --pool=threads --maxWorkers=1 --globals`

Expected: FAIL with missing service module or missing `scheduled` state behavior.

- [ ] **Step 3: Extend the store and implement the service**

```js
// inside CampaignStore
updateManyRecipients(id, emails, patch) {
  const emailSet = new Set(emails);
  const items = this.readAll();
  const campaign = items.find((item) => item.id === id);
  if (!campaign) return null;
  campaign.recipients.forEach((recipient) => {
    if (emailSet.has(recipient.email)) {
      Object.assign(recipient, patch);
    }
  });
  this.writeAll(items);
  return campaign;
}
```

```js
const {
  computeTodayPlannedCount,
  getNextRunAt,
} = require("../lib/gmailBatchPolicy");

class CampaignService {
  constructor({ campaignStore }) {
    this.campaignStore = campaignStore;
  }

  createFromPreview(preview) {
    const campaign = this.campaignStore.create({
      subject: preview.subject,
      body: preview.body,
      sendMode: preview.sendMode,
      todayPlannedCount: preview.batch.todayPlannedCount,
      nextRunAt: preview.batch.nextRunAt,
      recipients: preview.recipients,
    });

    const todaysEmails = campaign.recipients
      .slice(0, preview.batch.todayPlannedCount)
      .map((item) => item.email);

    return this.campaignStore.updateManyRecipients(campaign.id, todaysEmails, {
      status: "scheduled",
    });
  }

  getSummary(id) {
    const campaign = this.campaignStore.get(id);
    if (!campaign) return null;
    return {
      ...campaign,
      sentCount: campaign.recipients.filter((item) => item.status === "sent").length,
      failedCount: campaign.recipients.filter((item) => item.status === "failed").length,
      remainingCount: campaign.recipients.filter((item) => item.status === "queued").length,
      todayCount: campaign.recipients.filter((item) => item.status === "scheduled").length,
    };
  }

  listDueCampaigns(now) {
    return this.campaignStore
      .readAll()
      .filter((campaign) => campaign.status === "scheduled")
      .filter((campaign) => new Date(campaign.nextRunAt) <= now);
  }

  recordRecipientResult(id, result) {
    return this.campaignStore.updateRecipient(id, result.email, {
      status: result.success ? "sent" : "failed",
      sentAt: result.success ? new Date().toISOString() : null,
      error: result.success ? "" : result.error || "unknown error",
    });
  }

  prepareNextRun(id, now) {
    const campaign = this.campaignStore.get(id);
    if (!campaign) return null;

    const remainingQueued = campaign.recipients.filter((item) => item.status === "queued");
    if (!remainingQueued.length) {
      return this.campaignStore.updateCampaign(id, {
        status: "done",
        nextRunAt: null,
      });
    }

    const nextCount = computeTodayPlannedCount({
      remainingCount: remainingQueued.length,
    });
    const nextEmails = remainingQueued.slice(0, nextCount).map((item) => item.email);

    this.campaignStore.updateManyRecipients(id, nextEmails, {
      status: "scheduled",
    });

    return this.campaignStore.updateCampaign(id, {
      nextRunAt: getNextRunAt(now),
    });
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run test/campaignService.test.js test/campaignStore.test.js --pool=threads --maxWorkers=1 --globals`

Expected: PASS with campaign creation and summary assertions succeeding.

- [ ] **Step 5: Commit**

```bash
git add src/lib/campaignStore.js src/services/campaignService.js test/campaignService.test.js test/campaignStore.test.js
git commit -m "feat: add campaign creation service"
```

## Task 5: Add Auto-Batch Routes and Campaign Status Page

**Files:**
- Modify: `src/app.js`
- Create: `views/campaign.ejs`
- Modify: `views/preview.ejs`
- Test: `test/app.test.js`

- [ ] **Step 1: Write the failing route tests**

```js
it("creates a campaign from an auto-batch preview", async () => {
  const app = createApp({
    storageDir: tempStorageDir,
    smtp: {
      host: "localhost",
      port: 2525,
      secure: false,
      user: "u",
      pass: "p",
      from: "from@example.com",
    },
  });

  const previewResponse = await request(app)
    .post("/preview")
    .type("form")
    .send({
      recipientsText: "a@example.com\nb@example.com",
      subject: "hello",
      body: "world",
      sendMode: "auto-batch",
    });

  const matched = previewResponse.text.match(/\/api\/campaigns\/([a-f0-9-]+)/i);
  expect(matched).toBeTruthy();
});

it("renders the campaign status page", async () => {
  const app = createApp({
    storageDir: tempStorageDir,
    smtp: {},
  });

  const response = await request(app).get("/campaigns/not-found");
  expect(response.status).toBe(404);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run test/app.test.js --pool=threads --maxWorkers=1 --globals`

Expected: FAIL because the preview page has no campaign start path and the app has no campaign routes.

- [ ] **Step 3: Wire campaign creation and status routes into the app**

```js
const { CampaignStore } = require("./lib/campaignStore");
const { CampaignService } = require("./services/campaignService");

function createApp(config) {
  const app = express();
  const previewStore = new PreviewStore();
  const jobStore = new JobStore();
  const campaignStore = new CampaignStore(config.storageDir);
  const campaignService = new CampaignService({ campaignStore });

  app.post("/api/campaigns/:previewId", (req, res) => {
    const preview = previewStore.consume(req.params.previewId);
    if (!preview) {
      return res.status(404).json({ error: "미리보기 정보가 만료되었습니다. 다시 생성해주세요." });
    }
    if (preview.sendMode !== "auto-batch") {
      return res.status(400).json({ error: "자동 분할 발송 미리보기만 캠페인으로 시작할 수 있습니다." });
    }
    const campaign = campaignService.createFromPreview(preview);
    return res.json({ campaignId: campaign.id });
  });

  app.get("/campaigns/:campaignId", (req, res) => {
    const campaign = campaignService.getSummary(req.params.campaignId);
    if (!campaign) {
      return res.status(404).send("캠페인을 찾을 수 없습니다.");
    }
    return res.render("campaign", { campaign });
  });

  app.get("/api/campaigns/:campaignId", (req, res) => {
    const campaign = campaignService.getSummary(req.params.campaignId);
    if (!campaign) {
      return res.status(404).json({ error: "캠페인을 찾을 수 없습니다." });
    }
    return res.json(campaign);
  });
}
```

- [ ] **Step 4: Add the campaign view and preview-page start action**

```html
<!-- inside views/preview.ejs -->
<script>
  const startCampaignButton = document.getElementById("startCampaignButton");
  if (startCampaignButton) {
    startCampaignButton.addEventListener("click", async () => {
      startCampaignButton.disabled = true;
      const response = await fetch("/api/campaigns/<%= previewId %>", { method: "POST" });
      const data = await response.json();
      if (!response.ok) {
        alert(data.error || "캠페인 시작 실패");
        startCampaignButton.disabled = false;
        return;
      }
      window.location.href = "/campaigns/" + data.campaignId;
    });
  }
</script>
```

```html
<!-- views/campaign.ejs -->
<h1>자동 분할 발송 캠페인</h1>
<div class="card">
  <p>상태: <%= campaign.status %></p>
  <p>오늘 발송 예정: <%= campaign.todayCount %></p>
  <p>누적 성공: <%= campaign.sentCount %></p>
  <p>실패: <%= campaign.failedCount %></p>
  <p>남은 대기: <%= campaign.remainingCount %></p>
  <p>다음 자동 발송: <%= campaign.nextRunAt %></p>
</div>
```

- [ ] **Step 5: Run the route tests to verify they pass**

Run: `npx vitest run test/app.test.js --pool=threads --maxWorkers=1 --globals`

Expected: PASS for existing immediate-send tests plus the new campaign route coverage.

- [ ] **Step 6: Commit**

```bash
git add src/app.js views/preview.ejs views/campaign.ejs test/app.test.js
git commit -m "feat: add auto-batch campaign routes"
```

## Task 6: Add Background Scheduler and Recipient-Subset Delivery

**Files:**
- Create: `src/services/campaignScheduler.js`
- Modify: `src/services/mailer.js`
- Modify: `src/services/campaignService.js`
- Modify: `src/server.js`
- Create: `test/campaignScheduler.test.js`
- Modify: `README.md`

- [ ] **Step 1: Write the failing scheduler tests**

```js
const fs = require("fs");
const path = require("path");
const { CampaignStore } = require("../src/lib/campaignStore");
const { CampaignService } = require("../src/services/campaignService");
const { runDueCampaignsOnce } = require("../src/services/campaignScheduler");

describe("campaignScheduler", () => {
  const storageDir = path.join(process.cwd(), "storage-test-scheduler");

  beforeEach(() => {
    fs.rmSync(storageDir, { recursive: true, force: true });
  });

  afterEach(() => {
    fs.rmSync(storageDir, { recursive: true, force: true });
  });

  it("sends only scheduled recipients and leaves queued recipients for later", async () => {
    const campaignStore = new CampaignStore(storageDir);
    const campaignService = new CampaignService({ campaignStore });
    const campaign = campaignService.createFromPreview({
      subject: "Promo",
      body: "Body",
      sendMode: "auto-batch",
      recipients: [
        { email: "a@example.com", name: "A" },
        { email: "b@example.com", name: "B" },
        { email: "c@example.com", name: "C" },
      ],
      attachments: [],
      batch: {
        todayPlannedCount: 2,
        nextRunAt: "2026-04-21T01:00:00.000Z",
      },
    });

    const sent = [];
    await runDueCampaignsOnce({
      now: new Date("2026-04-20T01:00:00.000Z"),
      campaignService,
      sendRecipients: async ({ recipients }) => {
        recipients.forEach((recipient) => sent.push(recipient.email));
        return recipients.map((recipient) => ({ email: recipient.email, success: true }));
      },
    });

    const saved = campaignStore.get(campaign.id);
    expect(sent).toEqual(["a@example.com", "b@example.com"]);
    expect(saved.recipients.find((item) => item.email === "a@example.com").status).toBe("sent");
    expect(saved.recipients.find((item) => item.email === "c@example.com").status).toBe("queued");
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run test/campaignScheduler.test.js --pool=threads --maxWorkers=1 --globals`

Expected: FAIL with missing scheduler module or missing due-campaign execution logic.

- [ ] **Step 3: Add subset delivery support in the mailer**

```js
async function sendSubset({ transporter, smtpFrom, preview, recipients, onResult }) {
  for (const recipient of recipients) {
    try {
      for (const attachment of preview.attachments) {
        ensureFileExists(attachment.storedPath);
      }
      await transporter.sendMail({
        from: smtpFrom,
        to: recipient.email,
        subject: preview.subject,
        text: preview.body,
        attachments: preview.attachments.map(toNodeMailerAttachment),
      });
      const result = { email: recipient.email, success: true };
      onResult(result);
    } catch (error) {
      const result = {
        email: recipient.email,
        success: false,
        error: error.message || "unknown error",
      };
      onResult(result);
    }
  }
}
```

- [ ] **Step 4: Implement due-campaign execution and rescheduling**

```js
function startCampaignScheduler({ intervalMs = 60_000, runOnce }) {
  const timer = setInterval(() => {
    runOnce().catch((error) => {
      console.error("campaign scheduler failed", error);
    });
  }, intervalMs);

  return () => clearInterval(timer);
}

async function runDueCampaignsOnce({ now = new Date(), campaignService, sendRecipients }) {
  const dueCampaigns = campaignService.listDueCampaigns(now);

  for (const campaign of dueCampaigns) {
    const scheduledRecipients = campaign.recipients.filter((item) => item.status === "scheduled");
    const results = await sendRecipients({
      preview: campaign,
      recipients: scheduledRecipients,
    });

    results.forEach((result) => {
      campaignService.recordRecipientResult(campaign.id, result);
    });

    campaignService.prepareNextRun(campaign.id, now);
  }
}

module.exports = {
  startCampaignScheduler,
  runDueCampaignsOnce,
};
```

```js
// inside src/server.js
const { startCampaignScheduler } = require("./services/campaignScheduler");

const config = getConfig();
const app = createApp(config);

startCampaignScheduler({
  config,
  intervalMs: 60_000,
});

app.listen(config.port, () => {
  console.log(`Mail sender running on http://localhost:${config.port}`);
});
```

- [ ] **Step 5: Update the README with the scheduler behavior**

```md
## 자동 분할 발송

- Gmail 개인 계정 기준의 보수적 일일 발송량으로 동작합니다.
- 첫 확인 이후에는 남은 수신자를 다음 날 자동으로 이어서 발송합니다.
- 이 기능이 동작하려면 앱 프로세스가 계속 실행 중이어야 합니다.
```

- [ ] **Step 6: Run the scheduler tests and full suite**

Run: `npx vitest run test/campaignScheduler.test.js --pool=threads --maxWorkers=1 --globals`

Expected: PASS with due-recipient execution verified.

Run: `npm test`

Expected: PASS for all existing and new tests.

- [ ] **Step 7: Commit**

```bash
git add src/services/campaignScheduler.js src/services/mailer.js src/services/campaignService.js src/server.js README.md test/campaignScheduler.test.js
git commit -m "feat: add background auto-batch scheduler"
```

## Self-Review Checklist

- Spec coverage:
  - Separate auto-batch mode: covered in Task 3 and Task 5.
  - Initial confirmation with today/remaining counts: covered in Task 3.
  - Persistent multi-day campaign state: covered in Task 1 and Task 4.
  - Background daily continuation: covered in Task 2 and Task 6.
  - Failure records without stopping the full batch: covered in Task 6.
  - Existing immediate-send behavior unchanged: regression checks in Task 3, Task 5, and Task 6.
- Placeholder scan:
  - No `TODO`, `TBD`, or “implement later” markers in the plan body.
- Type consistency:
  - `sendMode`, `todayPlannedCount`, `nextRunAt`, `scheduled`, `queued`, `sent`, and `failed` are used consistently across tasks.
