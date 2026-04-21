const path = require("path");
const fs = require("fs");
const express = require("express");
const multer = require("multer");
const { PreviewStore } = require("./lib/previewStore");
const { JobStore } = require("./lib/jobStore");
const { CampaignStore } = require("./lib/campaignStore");
const { AttachmentLibrary } = require("./lib/attachmentLibrary");
const { buildPreviewPayload } = require("./services/previewBuilder");
const { CampaignService } = require("./services/campaignService");
const { createTransporter, sendSequential } = require("./services/mailer");
const { validateSmtpConfig } = require("./config");

function toArray(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  return [value];
}

function createApp(config) {
  const app = express();
  const previewStore = new PreviewStore();
  const jobStore = new JobStore();
  const campaignStore = new CampaignStore(config.storageDir);
  const campaignService = new CampaignService({ campaignStore });
  const library = new AttachmentLibrary(config.storageDir);

  const tmpDir = path.join(config.storageDir, "tmp");
  fs.mkdirSync(tmpDir, { recursive: true });
  const upload = multer({
    dest: tmpDir,
  });

  app.set("view engine", "ejs");
  app.set("views", path.join(__dirname, "..", "views"));
  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());
  app.use("/static", express.static(path.join(__dirname, "..", "public")));

  app.get("/", (_req, res) => {
    return res.render("index", {
      error: "",
      data: {},
      library: library.list(),
    });
  });

  app.post(
    "/preview",
    upload.fields([
      { name: "recipientsCsv", maxCount: 1 },
      { name: "newAttachments", maxCount: 3 },
    ]),
    (req, res) => {
      try {
        const csvFile = req.files?.recipientsCsv?.[0];
        const newFiles = req.files?.newAttachments || [];

        const persistedUploads = newFiles.map((file) => library.addUploadedFile(file));
        const selectedIds = toArray(req.body.selectedAttachmentIds);
        const selectedFromLibrary = library.getByIds(selectedIds);

        const previewPayload = buildPreviewPayload({
          recipientsText: req.body.recipientsText,
          csvBuffer: csvFile ? fs.readFileSync(csvFile.path) : null,
          subject: req.body.subject,
          body: req.body.body,
          sendMode: req.body.sendMode,
          uploadedAttachments: persistedUploads,
          selectedLibraryAttachments: selectedFromLibrary,
        });

        const previewId = previewStore.save(previewPayload);
        return res.render("preview", {
          previewId,
          preview: previewPayload,
        });
      } catch (error) {
        return res.status(400).render("index", {
          error: error.message || "미리보기 생성 중 오류가 발생했습니다.",
          data: req.body || {},
          library: library.list(),
        });
      } finally {
        const csvFile = req.files?.recipientsCsv?.[0];
        if (csvFile?.path) {
          fs.rmSync(csvFile.path, { force: true });
        }
      }
    }
  );

  app.get("/preview/:previewId", (req, res) => {
    const preview = previewStore.get(req.params.previewId);
    if (!preview) {
      return res.status(404).send("미리보기 정보를 찾을 수 없습니다.");
    }
    return res.render("preview", {
      previewId: req.params.previewId,
      preview,
    });
  });

  app.post("/api/campaigns/:previewId", (req, res) => {
    try {
      const previewId = req.params.previewId;
      const preview = previewStore.get(previewId);
      if (!preview) {
        return res.status(404).json({
          error: "미리보기 정보가 만료되었습니다. 다시 생성해주세요.",
        });
      }

      if (preview.sendMode !== "auto-batch") {
        return res.status(400).json({
          error: "자동 분할 발송 미리보기만 캠페인으로 시작할 수 있습니다.",
        });
      }

      const consumedPreview = previewStore.consume(previewId);
      if (!consumedPreview) {
        return res.status(404).json({
          error: "미리보기 정보가 만료되었습니다. 다시 생성해주세요.",
        });
      }

      const campaign = campaignService.createFromPreview(consumedPreview);
      return res.json({ campaignId: campaign.id });
    } catch (error) {
      return res.status(400).json({
        error: error.message || "캠페인 생성을 시작할 수 없습니다.",
      });
    }
  });

  app.get("/campaigns/:campaignId", (req, res) => {
    const summary = campaignService.getSummary(req.params.campaignId);
    if (!summary) {
      return res.status(404).send("캠페인을 찾을 수 없습니다.");
    }
    return res.render("campaign", { campaign: summary });
  });

  app.get("/api/campaigns/:campaignId", (req, res) => {
    const summary = campaignService.getSummary(req.params.campaignId);
    if (!summary) {
      return res.status(404).json({
        error: "캠페인을 찾을 수 없습니다.",
      });
    }
    return res.json(summary);
  });

  app.post("/api/send/:previewId", async (req, res) => {
    try {
      validateSmtpConfig(config.smtp);
      const transporter = createTransporter(config.smtp);
      const preview = previewStore.consume(req.params.previewId);
      if (!preview) {
        return res.status(404).json({
          error: "미리보기 정보가 만료되었습니다. 다시 생성해주세요.",
        });
      }
      const job = jobStore.create(req.params.previewId, preview.recipients.length);
      jobStore.markSending(job.id);

      sendSequential({
        transporter,
        smtpFrom: config.smtp.from,
        preview,
        onResult: (result) => jobStore.addResult(job.id, result),
      })
        .then(() => {
          jobStore.complete(job.id);
        })
        .catch((error) => {
          jobStore.fail(job.id, error.message || "발송 작업 실패");
        });

      return res.json({ jobId: job.id });
    } catch (error) {
      return res.status(400).json({
        error: error.message || "발송을 시작할 수 없습니다.",
      });
    }
  });

  app.get("/jobs/:jobId", (req, res) => {
    const job = jobStore.get(req.params.jobId);
    if (!job) {
      return res.status(404).send("발송 작업을 찾을 수 없습니다.");
    }
    return res.render("job", { jobId: req.params.jobId });
  });

  app.get("/api/jobs/:jobId", (req, res) => {
    const job = jobStore.get(req.params.jobId);
    if (!job) {
      return res.status(404).json({
        error: "작업 정보를 찾을 수 없습니다.",
      });
    }
    return res.json(job);
  });

  return app;
}

module.exports = { createApp };
