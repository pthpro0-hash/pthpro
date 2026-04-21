const { getConfig } = require("./config");
const { createApp } = require("./app");
const { CampaignStore } = require("./lib/campaignStore");
const { CampaignService } = require("./services/campaignService");
const { createTransporter, sendSequentialSubset } = require("./services/mailer");
const {
  startCampaignScheduler,
  runDueCampaignsOnce,
} = require("./services/campaignScheduler");

const config = getConfig();
const app = createApp(config);
const schedulerCampaignService = new CampaignService({
  campaignStore: new CampaignStore(config.storageDir),
});

app.listen(config.port, () => {
  const scheduler = startCampaignScheduler({
    runOnce: async () => {
      if (
        !config.smtp?.host ||
        !config.smtp?.port ||
        !config.smtp?.user ||
        !config.smtp?.pass ||
        !config.smtp?.from
      ) {
        return;
      }

      await runDueCampaignsOnce({
        campaignService: schedulerCampaignService,
        sendRecipients: async ({ campaign, recipients, onResult }) => {
          const transporter = createTransporter(config.smtp);
          await sendSequentialSubset({
            transporter,
            smtpFrom: config.smtp.from,
            preview: campaign,
            recipients,
            onResult,
          });
        },
      });
    },
  });

  process.once("SIGINT", () => scheduler.stop());
  process.once("SIGTERM", () => scheduler.stop());

  // eslint-disable-next-line no-console
  console.log(`Mail sender running on http://localhost:${config.port}`);
});
