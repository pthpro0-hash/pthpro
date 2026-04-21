const {
  computeTodayPlannedCount,
  getNextRunAt,
} = require("../lib/gmailBatchPolicy");

class CampaignService {
  constructor({ campaignStore }) {
    this.campaignStore = campaignStore;
  }

  createFromPreview(preview) {
    const recipients = preview.recipients || [];
    const attachments = preview.attachments || [];
    const rawTodayPlannedCount = Number(preview.batch?.todayPlannedCount);
    const sanitizedTodayPlannedCount = Math.max(
      0,
      Math.min(
        recipients.length,
        Number.isFinite(rawTodayPlannedCount) ? Math.floor(rawTodayPlannedCount) : 0
      )
    );

    const initialNextRunAt =
      sanitizedTodayPlannedCount > 0 ? null : preview.batch?.nextRunAt || null;

    const campaign = this.campaignStore.create({
      subject: preview.subject,
      body: preview.body,
      sendMode: preview.sendMode,
      todayPlannedCount: sanitizedTodayPlannedCount,
      nextRunAt: initialNextRunAt,
      recipients,
    });
    const campaignWithAttachments =
      this.campaignStore.updateCampaign(campaign.id, { attachments }) || campaign;

    if (sanitizedTodayPlannedCount === 0) {
      return campaignWithAttachments;
    }

    const todaysEmails = (campaignWithAttachments.recipients || [])
      .slice(0, sanitizedTodayPlannedCount)
      .map((recipient) => recipient.email);

    return this.campaignStore.updateManyRecipients(campaign.id, todaysEmails, {
      status: "scheduled",
    });
  }

  getSummary(id) {
    const campaign = this.campaignStore.get(id);
    if (!campaign) {
      return null;
    }

    const recipients = campaign.recipients || [];

    return {
      ...campaign,
      sentCount: recipients.filter((recipient) => recipient.status === "sent").length,
      failedCount: recipients.filter((recipient) => recipient.status === "failed").length,
      remainingCount: recipients.filter((recipient) => recipient.status === "queued").length,
      todayCount: recipients.filter((recipient) => recipient.status === "scheduled").length,
    };
  }

  listDueCampaigns(now = new Date()) {
    return this.campaignStore
      .readAll()
      .filter((campaign) => campaign.sendMode === "auto-batch")
      .filter((campaign) => campaign.status === "scheduled")
      .filter((campaign) => {
        if (!campaign.nextRunAt) {
          return true;
        }
        const nextRunTimestamp = new Date(campaign.nextRunAt).getTime();
        if (Number.isNaN(nextRunTimestamp)) {
          return true;
        }
        return nextRunTimestamp <= now.getTime();
      });
  }

  recordRecipientResult(id, result) {
    return this.campaignStore.updateRecipient(id, result.email, {
      status: result.success ? "sent" : "failed",
      sentAt: result.success ? new Date().toISOString() : null,
      error: result.success ? "" : result.error || "unknown error",
    });
  }

  prepareNextRun(id, now = new Date()) {
    const campaign = this.campaignStore.get(id);
    if (!campaign) {
      return null;
    }

    const queuedRecipients = (campaign.recipients || []).filter(
      (recipient) => recipient.status === "queued"
    );

    if (queuedRecipients.length === 0) {
      return this.campaignStore.updateCampaign(id, {
        status: "done",
        nextRunAt: null,
      });
    }

    const nextCount = computeTodayPlannedCount({
      remainingCount: queuedRecipients.length,
    });

    if (nextCount > 0) {
      const nextEmails = queuedRecipients
        .slice(0, nextCount)
        .map((recipient) => recipient.email);

      this.campaignStore.updateManyRecipients(id, nextEmails, {
        status: "scheduled",
      });
    }

    return this.campaignStore.updateCampaign(id, {
      status: "scheduled",
      nextRunAt: getNextRunAt(now).toISOString(),
    });
  }
}

module.exports = { CampaignService };
