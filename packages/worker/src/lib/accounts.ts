import { getEffectivePlan } from './subscriptions'
import type {
  AccountProfile,
  AccountRow,
  AccountWalletRow,
  Env,
  SessionAccount,
} from '../types'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const USERNAME_REGEX = /^[a-z0-9_]{3,24}$/

function normalizeWalletAddress(walletAddress: string): string {
  return walletAddress.trim().toLowerCase()
}

export function normalizeNullable(value?: string | null): string | null {
  if (value == null) return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

export function normalizeEmail(value?: string | null): string | null {
  const normalized = normalizeNullable(value)
  return normalized ? normalized.toLowerCase() : null
}

export function normalizeUsername(value?: string | null): string | null {
  const normalized = normalizeNullable(value)
  return normalized ? normalized.toLowerCase() : null
}

export function normalizeDisplayName(value?: string | null): string | null {
  return normalizeNullable(value)
}

const DATA_IMAGE_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/]+=*$/i

export function normalizeAvatarUrl(value?: string | null): string | null {
  const normalized = normalizeNullable(value)
  if (!normalized) return null

  // Uploaded-photo path: the frontend resizes to a small thumbnail and
  // sends it as a data URL, stored as-is — no object storage (R2) is
  // provisioned yet, and a compressed ~128px avatar is small enough that
  // storing it inline in the accounts row is fine.
  if (DATA_IMAGE_URL_RE.test(normalized)) return normalized

  const candidate = /^https?:\/\//i.test(normalized) ? normalized : `https://${normalized}`
  try {
    const url = new URL(candidate)
    if (!['http:', 'https:'].includes(url.protocol)) return null
    return url.toString()
  } catch {
    return null
  }
}

export function normalizeBio(value?: string | null): string | null {
  const normalized = normalizeNullable(value)
  return normalized ? normalized.slice(0, 280) : null
}

export function normalizeTimezone(value?: string | null): string | null {
  const normalized = normalizeNullable(value)
  return normalized ? normalized.slice(0, 80) : null
}

export function normalizeWebsiteUrl(value?: string | null): string | null {
  const normalized = normalizeNullable(value)
  if (!normalized) return null

  const candidate = /^https?:\/\//i.test(normalized) ? normalized : `https://${normalized}`
  try {
    const url = new URL(candidate)
    if (!['http:', 'https:'].includes(url.protocol)) return null
    return url.toString()
  } catch {
    return null
  }
}

export function isValidEmail(value?: string | null): boolean {
  const normalized = normalizeEmail(value)
  return !!normalized && EMAIL_REGEX.test(normalized)
}

export function isValidUsername(value?: string | null): boolean {
  const normalized = normalizeUsername(value)
  return !!normalized && USERNAME_REGEX.test(normalized)
}

export async function getAccountById(env: Env, accountId: string): Promise<AccountRow | null> {
  const { results } = await env.DB.prepare(
    `SELECT id, email, username, display_name, avatar_url, bio, timezone, website_url,
            email_verified_at, telegram_chat_id, primary_wallet_address,
            auth_mode, created_at, updated_at
     FROM accounts
     WHERE id = ?
     LIMIT 1`,
  )
    .bind(accountId)
    .all<AccountRow>()

  return results[0] ?? null
}

export async function getAccountByWallet(env: Env, walletAddress: string): Promise<AccountRow | null> {
  const normalizedWallet = normalizeWalletAddress(walletAddress)
  const { results } = await env.DB.prepare(
    `SELECT a.id, a.email, a.username, a.display_name, a.avatar_url, a.bio, a.timezone,
            a.website_url, a.email_verified_at, a.telegram_chat_id, a.primary_wallet_address,
            a.auth_mode, a.created_at, a.updated_at
     FROM account_wallets aw
     JOIN accounts a ON a.id = aw.account_id
     WHERE aw.wallet_address = ?
     LIMIT 1`,
  )
    .bind(normalizedWallet)
    .all<AccountRow>()

  return results[0] ?? null
}

export async function resolveAccountIdFromWallet(env: Env, walletAddress: string): Promise<string | null> {
  const account = await getAccountByWallet(env, walletAddress)
  return account?.id ?? null
}

export async function listAccountWallets(env: Env, accountId: string): Promise<AccountWalletRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, account_id, wallet_address, chain_id, label, is_primary, created_at
     FROM account_wallets
     WHERE account_id = ?
     ORDER BY is_primary DESC, created_at ASC`,
  )
    .bind(accountId)
    .all<AccountWalletRow>()

  return results.map((wallet) => ({
    ...wallet,
    is_primary: Number(wallet.is_primary),
  }))
}

export async function buildAccountProfile(env: Env, account: AccountRow): Promise<AccountProfile> {
  const wallets = await listAccountWallets(env, account.id)
  const effectivePlan = await getEffectivePlan(env, account.id)
  return {
    ...account,
    effective_plan: effectivePlan,
    wallets,
  }
}

export async function createAccount(
  env: Env,
  input: {
    email: string
    username?: string | null
    displayName?: string | null
    passwordHash: string
    primaryWalletAddress?: string | null
  },
): Promise<AccountRow> {
  const email = normalizeEmail(input.email)
  const username = normalizeUsername(input.username)
  const displayName = normalizeDisplayName(input.displayName) ?? username
  const primaryWalletAddress = normalizeNullable(input.primaryWalletAddress)
  const normalizedPrimaryWallet = primaryWalletAddress
    ? normalizeWalletAddress(primaryWalletAddress)
    : null
  const accountId = crypto.randomUUID()
  const authMode = normalizedPrimaryWallet ? 'hybrid' : 'password'
  const createdAt = Math.floor(Date.now() / 1000)

  await env.DB.prepare(
    `INSERT INTO accounts
       (id, email, username, display_name, password_hash, primary_wallet_address, auth_mode, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      accountId,
      email,
      username,
      displayName,
      input.passwordHash,
      normalizedPrimaryWallet,
      authMode,
      createdAt,
      createdAt,
    )
    .run()

  if (normalizedPrimaryWallet) {
    await env.DB.prepare(
      `INSERT INTO account_wallets (account_id, wallet_address, chain_id, label, is_primary)
       VALUES (?, ?, ?, ?, 1)`,
    )
      .bind(accountId, normalizedPrimaryWallet, 8453, 'Primary wallet')
      .run()
  }

  const account = await getAccountById(env, accountId)
  if (!account) throw new Error('Failed to create account')
  return account
}

export async function linkWalletToAccount(
  env: Env,
  accountId: string,
  walletAddress: string,
  options?: {
    chainId?: number
    label?: string | null
    isPrimary?: boolean
  },
): Promise<AccountWalletRow> {
  const normalizedWallet = normalizeWalletAddress(walletAddress)
  const chainId = options?.chainId ?? 8453
  const label = normalizeNullable(options?.label) ?? 'Linked wallet'
  const existingAccount = await getAccountByWallet(env, normalizedWallet)
  if (existingAccount && existingAccount.id !== accountId) {
    throw new Error('Wallet is already linked to another account')
  }

  const plan = await getEffectivePlan(env, accountId)
  const { results: walletCounts } = await env.DB.prepare(
    'SELECT COUNT(*) AS count FROM account_wallets WHERE account_id = ?',
  )
    .bind(accountId)
    .all<{ count: number }>()
  const currentWalletCount = Number(walletCounts[0]?.count ?? 0)

  if (!existingAccount && currentWalletCount >= plan.walletLimit) {
    throw new Error('Wallet limit reached for current plan')
  }

  if (!existingAccount) {
    await env.DB.prepare(
      `INSERT INTO account_wallets (account_id, wallet_address, chain_id, label, is_primary)
       VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(accountId, normalizedWallet, chainId, label, options?.isPrimary ? 1 : 0)
      .run()
  }

  const { results } = await env.DB.prepare(
    `SELECT id, account_id, wallet_address, chain_id, label, is_primary, created_at
     FROM account_wallets
     WHERE wallet_address = ?
     LIMIT 1`,
  )
    .bind(normalizedWallet)
    .all<AccountWalletRow>()

  const wallet = results[0]
  if (!wallet) throw new Error('Failed to link wallet')
  return { ...wallet, is_primary: Number(wallet.is_primary) }
}

export function isAuthorizedAccount(sessionAccount: SessionAccount | null, accountId: string): boolean {
  return Boolean(sessionAccount && sessionAccount.account_id === accountId)
}