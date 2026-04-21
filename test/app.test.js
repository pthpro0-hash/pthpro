const request = require("supertest");
const fs = require("fs");
const path = require("path");
const { createApp } = require("../src/app");
const { CampaignService } = require("../src/services/campaignService");

const tempStorageDir = path.join(process.cwd(), "storage-test");

describe("app routes", () => {
  beforeEach(() => {
    fs.rmSync(tempStorageDir, { recursive: true, force: true });
  });

  afterEach(() => {
    fs.rmSync(tempStorageDir, { recursive: true, force: true });
  });

  it("returns 404 when send starts with missing preview id", async () => {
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

    const response = await request(app).post("/api/send/not-exists");
    expect(response.status).toBe(404);
    expect(response.body.error).toMatch(/만료/);
  });

  it("renders index page", async () => {
    const app = createApp({
      storageDir: tempStorageDir,
      smtp: {},
    });
    const response = await request(app).get("/");
    expect(response.status).toBe(200);
    expect(response.text).toMatch(/로컬 메일 발송기/);
    expect(response.text).toMatch(/name="sendMode"/);
    expect(response.text).toMatch(/value="immediate"/);
    expect(response.text).toMatch(/value="auto-batch"/);
    expect(response.text).toMatch(/value="immediate"[\s\S]*checked/);
  });

  it("prevents duplicate send start for the same preview", async () => {
    const app = createApp({
      storageDir: tempStorageDir,
      smtp: {
        host: "localhost",
        port: 1,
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
        recipientsText: "a@example.com",
        subject: "hello",
        body: "world",
      });

    expect(previewResponse.status).toBe(200);
    const matched = previewResponse.text.match(/\/api\/send\/([a-f0-9-]+)/i);
    expect(matched).toBeTruthy();
    const previewId = matched[1];

    const first = await request(app).post(`/api/send/${previewId}`);
    const second = await request(app).post(`/api/send/${previewId}`);

    expect(first.status).toBe(200);
    expect(first.body.jobId).toBeTruthy();
    expect(second.status).toBe(404);
    expect(second.body.error).toMatch(/만료/);
  });

  it("renders auto-batch preview UI when sendMode is auto-batch", async () => {
    const app = createApp({
      storageDir: tempStorageDir,
      smtp: {},
    });

    const response = await request(app)
      .post("/preview")
      .type("form")
      .send({
        recipientsText: "a@example.com\nb@example.com",
        subject: "hello",
        body: "world",
        sendMode: "auto-batch",
      });

    expect(response.status).toBe(200);
    expect(response.text).toMatch(/자동 분할 발송/);
    expect(response.text).toMatch(/id="startCampaignButton"/);
    expect(response.text).toMatch(/\/api\/campaigns\/[a-f0-9-]+/i);
    expect(response.text).not.toMatch(/id="sendButton"/);
  });

  it("creates campaign from auto-batch preview and returns campaignId", async () => {
    const app = createApp({
      storageDir: tempStorageDir,
      smtp: {},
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

    expect(previewResponse.status).toBe(200);
    const matched = previewResponse.text.match(/\/api\/campaigns\/([a-f0-9-]+)/i);
    expect(matched).toBeTruthy();
    const previewId = matched[1];

    const createResponse = await request(app).post(`/api/campaigns/${previewId}`);

    expect(createResponse.status).toBe(200);
    expect(createResponse.body.campaignId).toMatch(/^[a-f0-9-]+$/i);

    const campaignPageResponse = await request(app).get(
      `/campaigns/${createResponse.body.campaignId}`
    );
    expect(campaignPageResponse.status).toBe(200);
    expect(campaignPageResponse.text).toMatch(/캠페인 상태/);
  });

  it("returns 404 for missing campaign page and campaign api", async () => {
    const app = createApp({
      storageDir: tempStorageDir,
      smtp: {},
    });

    const pageResponse = await request(app).get("/campaigns/not-found");
    expect(pageResponse.status).toBe(404);

    const jsonResponse = await request(app).get("/api/campaigns/not-found");
    expect(jsonResponse.status).toBe(404);
    expect(jsonResponse.body.error).toMatch(/캠페인/);
  });

  it("returns 400 when campaign creation is requested for immediate preview", async () => {
    const app = createApp({
      storageDir: tempStorageDir,
      smtp: {},
    });

    const previewResponse = await request(app)
      .post("/preview")
      .type("form")
      .send({
        recipientsText: "a@example.com",
        subject: "hello",
        body: "world",
        sendMode: "immediate",
      });

    expect(previewResponse.status).toBe(200);
    const matched = previewResponse.text.match(/\/api\/send\/([a-f0-9-]+)/i);
    expect(matched).toBeTruthy();
    const previewId = matched[1];

    const createResponse = await request(app).post(`/api/campaigns/${previewId}`);

    expect(createResponse.status).toBe(400);
    expect(createResponse.body.error).toMatch(/자동 분할 발송/);
  });

  it("does not invalidate immediate preview after campaign creation attempt", async () => {
    const app = createApp({
      storageDir: tempStorageDir,
      smtp: {
        host: "localhost",
        port: 1,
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
        recipientsText: "a@example.com",
        subject: "hello",
        body: "world",
        sendMode: "immediate",
      });

    expect(previewResponse.status).toBe(200);
    const matched = previewResponse.text.match(/\/api\/send\/([a-f0-9-]+)/i);
    expect(matched).toBeTruthy();
    const previewId = matched[1];

    const createResponse = await request(app).post(`/api/campaigns/${previewId}`);
    expect(createResponse.status).toBe(400);

    const sendResponse = await request(app).post(`/api/send/${previewId}`);
    expect(sendResponse.status).toBe(200);
    expect(sendResponse.body.jobId).toBeTruthy();
  });

  it("preserves auto-batch preview when campaign creation fails", async () => {
    const app = createApp({
      storageDir: tempStorageDir,
      smtp: {},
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

    expect(previewResponse.status).toBe(200);
    const matched = previewResponse.text.match(/\/api\/campaigns\/([a-f0-9-]+)/i);
    expect(matched).toBeTruthy();
    const previewId = matched[1];

    const createSpy = vi
      .spyOn(CampaignService.prototype, "createFromPreview")
      .mockImplementation(() => {
        throw new Error("forced campaign create failure");
      });

    try {
      const failedCreateResponse = await request(app).post(`/api/campaigns/${previewId}`);
      expect(failedCreateResponse.status).toBe(400);
      expect(failedCreateResponse.body.error).toMatch(/forced campaign create failure/);

      const previewStillExistsResponse = await request(app).get(`/preview/${previewId}`);
      expect(previewStillExistsResponse.status).toBe(200);
      expect(previewStillExistsResponse.text).toMatch(/id="startCampaignButton"/);
    } finally {
      createSpy.mockRestore();
    }

    const retryCreateResponse = await request(app).post(`/api/campaigns/${previewId}`);
    expect(retryCreateResponse.status).toBe(200);
    expect(retryCreateResponse.body.campaignId).toMatch(/^[a-f0-9-]+$/i);
  });
});
