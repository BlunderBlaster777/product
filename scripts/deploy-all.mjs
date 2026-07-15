import { runCommand, ROOT_DIR } from "./lib/cloudflare.mjs";

runCommand("node", ["./scripts/deploy-worker.mjs"], { cwd: ROOT_DIR });
runCommand("node", ["./scripts/deploy-frontend.mjs"], { cwd: ROOT_DIR });