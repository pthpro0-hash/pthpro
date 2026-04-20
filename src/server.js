const { getConfig } = require("./config");
const { createApp } = require("./app");

const config = getConfig();
const app = createApp(config);

app.listen(config.port, () => {
  // eslint-disable-next-line no-console
  console.log(`Mail sender running on http://localhost:${config.port}`);
});
