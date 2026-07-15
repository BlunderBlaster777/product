import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(SCRIPT_DIR, "..", "..");
export const WORKER_DIR = path.join(ROOT_DIR, "packages", "worker");
export const FRONTEND_DIR = path.join(ROOT_DIR, "packages", "frontend");

export function getWranglerEntrypoint() {
  return path.join(WORKER_DIR, "node_modules", "wrangler", "bin", "wrangler.js");
}

function quoteShellToken(token) {
  if (!token) return '""';
  if (!/[\s"]/u.test(token)) return token;
  return `"${token.replace(/"/gu, '\\"')}"`;
}

function parseEnvFile(envText) {
  const values = {};

  for (const rawLine of envText.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const separatorIndex = line.indexOf("=");
    if (separatorIndex === -1) continue;

    const key = line.slice(0, separatorIndex).trim();
    let value = line.slice(separatorIndex + 1).trim();

    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }

    values[key] = value;
  }

  return values;
}

function readRootEnv() {
  const envPath = path.join(ROOT_DIR, ".env");
  if (!existsSync(envPath)) return {};
  return parseEnvFile(readFileSync(envPath, "utf8"));
}

export function resolveCloudflareEnv() {
  const fileEnv = readRootEnv();
  const env = { ...process.env };

  env.CLOUDFLARE_API_TOKEN = env.CLOUDFLARE_API_TOKEN ?? fileEnv.CLOUDFLARE_API_TOKEN ?? env.CLOUDFLARE_TOKEN ?? fileEnv.CLOUDFLARE_TOKEN;
  env.CLOUDFLARE_ACCOUNT_ID = env.CLOUDFLARE_ACCOUNT_ID ?? fileEnv.CLOUDFLARE_ACCOUNT_ID;
  env.CI = env.CI ?? "1";

  if (!env.CLOUDFLARE_API_TOKEN) {
    throw new Error("Missing CLOUDFLARE_API_TOKEN. Set it directly or provide CLOUDFLARE_TOKEN in the root .env file.");
  }

  if (!env.CLOUDFLARE_ACCOUNT_ID) {
    throw new Error("Missing CLOUDFLARE_ACCOUNT_ID. Set it in your shell or the root .env file.");
  }

  return env;
}

export function runCommand(command, args, options = {}) {
  const useShell = options.shell ?? (process.platform === "win32" && !command.includes(path.sep));
  const spawnOptions = {
    cwd: options.cwd ?? ROOT_DIR,
    env: options.env ?? process.env,
    shell: useShell,
    stdio: "inherit",
  };

  let attempt = 0;
  const retries = options.retries ?? 0;

  while (true) {
    const result = useShell
      ? spawnSync([quoteShellToken(command), ...args.map(quoteShellToken)].join(" "), spawnOptions)
      : spawnSync(command, args, spawnOptions);

    if (result.error) throw result.error;
    if (result.status === 0) return;

    if (attempt >= retries) {
      throw new Error(`${command} ${args.join(" ")} failed with exit code ${result.status ?? "unknown"}`);
    }

    attempt += 1;
    console.warn(`Retrying command after failure (${attempt}/${retries}): ${command} ${args.join(" ")}`);
  }
}

export function runWrangler(args, options = {}) {
  return runCommand(process.execPath, [getWranglerEntrypoint(), ...args], {
    cwd: options.cwd ?? WORKER_DIR,
    env: options.env ?? process.env,
    retries: options.retries ?? 0,
    shell: false,
  });
}