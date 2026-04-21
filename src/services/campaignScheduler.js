async function runDueCampaignsOnce({
  now = new Date(),
  campaignService,
  sendRecipients,
}) {
  if (!campaignService || typeof campaignService.listDueCampaigns !== "function") {
    throw new Error("campaignService.listDueCampaigns is required");
  }
  if (typeof sendRecipients !== "function") {
    throw new Error("sendRecipients is required");
  }

  const dueCampaigns = campaignService.listDueCampaigns(now);
  for (const campaign of dueCampaigns) {
    const scheduledRecipients = (campaign.recipients || []).filter(
      (recipient) => recipient.status === "scheduled"
    );
    const scheduledRecipientEmails = new Set(
      scheduledRecipients.map((recipient) => String(recipient.email || "").toLowerCase())
    );

    try {
      await sendRecipients({
        campaign,
        recipients: scheduledRecipients,
        onResult: (result) => campaignService.recordRecipientResult(campaign.id, result),
      });
    } catch (error) {
      const latestCampaign = campaignService.getSummary(campaign.id) || campaign;
      const remainingScheduledRecipients = (latestCampaign.recipients || []).filter(
        (recipient) =>
          recipient.status === "scheduled" &&
          scheduledRecipientEmails.has(String(recipient.email || "").toLowerCase())
      );

      for (const recipient of remainingScheduledRecipients) {
        campaignService.recordRecipientResult(campaign.id, {
          email: recipient.email,
          success: false,
          error: error.message || "scheduler send failure",
        });
      }
    } finally {
      campaignService.prepareNextRun(campaign.id, now);
    }
  }
}

function startCampaignScheduler({ intervalMs = 60000, runOnce }) {
  if (typeof runOnce !== "function") {
    throw new Error("runOnce is required");
  }

  let running = false;
  const execute = async () => {
    if (running) {
      return;
    }
    running = true;
    try {
      await runOnce();
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error("Campaign scheduler cycle failed:", error);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => {
    void execute();
  }, intervalMs);
  if (typeof timer.unref === "function") {
    timer.unref();
  }

  void execute();

  return {
    stop() {
      clearInterval(timer);
    },
  };
}

module.exports = {
  startCampaignScheduler,
  runDueCampaignsOnce,
};
