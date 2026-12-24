import { loadEnvConfig } from "./config.js";
import { createApp } from "./app.js";

const config = loadEnvConfig();
const app = createApp({ config });

app.listen(config.apiPort, () => {
  console.log(`API listening on http://localhost:${config.apiPort}`);
});
