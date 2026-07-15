import path from "node:path";
import { FRONTEND_DIR, resolveCloudflareEnv, runCommand, runWrangler } from "./lib/cloudflare.mjs";

const env = resolveCloudflareEnv();
const projectName = process.env.CLOUDFLARE_PAGES_PROJECT_NAME ?? "defi-alert-frontend";
const branch = process.env.CLOUDFLARE_PAGES_BRANCH ?? "main";
const outputDir = path.join(FRONTEND_DIR, "out");
const commitHash = process.env.CLOUDFLARE_PAGES_COMMIT_HASH ?? `local-${Date.now().toString(36)}`;
const commitMessage = process.env.CLOUDFLARE_PAGES_COMMIT_MESSAGE ?? "Manual Pages deploy via pnpm deploy:frontend";

runCommand("pnpm", ["build"], { cwd: FRONTEND_DIR, env });
runWrangler(
  [
    "pages",
    "deploy",
    outputDir,
    "--project-name",
    projectName,
    "--branch",
    branch,
    "--commit-dirty=true",
    "--commit-hash",
    commitHash,
    "--commit-message",
    commitMessage,
  ],
  { cwd: FRONTEND_DIR, env, retries: 1 },
);