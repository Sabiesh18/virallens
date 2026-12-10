import { createApp } from './app.js';

const { app, config } = createApp();

app.listen(config.apiPort, () => {
  console.log(`[api] ViralLens DocChat API listening on http://localhost:${config.apiPort}`);
});
