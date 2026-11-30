'use strict';

const { loadConfig } = require('./config');
const { createApp } = require('./app');

const config = loadConfig();

if (!config.staffDemoToken || config.staffDemoToken === 'change-me') {
  console.warn(
    '[warn] STAFF_DEMO_TOKEN is empty or still the placeholder. Set your own value in the root .env ' +
      '(staff endpoints reject every request when it is empty).'
  );
}

const app = createApp({ config });

app.listen(config.port, () => {
  console.log(
    `[backend] listening on http://localhost:${config.port} ` +
      `(DB_MODE=${config.dbMode}, AI_MODE=${config.aiMode}, CORS origin ${config.frontendOrigin})`
  );
});
