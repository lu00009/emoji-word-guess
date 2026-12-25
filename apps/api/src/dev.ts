import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { loadEnvConfig } from "./config.js";
import { createApp } from "./app.js";

const rootEnvUrl = new URL("../../../.env", import.meta.url);
if (existsSync(rootEnvUrl)) {
  loadEnvFile(rootEnvUrl);
}

const config = loadEnvConfig();
const app = createApp({ config });

app.listen(config.apiPort, () => {
  console.log(`API listening on http://localhost:${config.apiPort}`);
});
