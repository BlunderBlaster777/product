import { resolveCloudflareEnv, runWrangler, WORKER_DIR } from "./lib/cloudflare.mjs";

const env = resolveCloudflareEnv();
runWrangler(["deploy"], { cwd: WORKER_DIR, env, retries: 1 });