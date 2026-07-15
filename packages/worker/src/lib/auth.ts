import { createHash, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Env, SessionAccount } from '../types'

const PASSWORD_SCHEME = 'pbkdf2_sha256'
const PASSWORD_ITERATIONS = 100000
const PASSWORD_SALT_BYTES = 16
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60
const PASSWORD_RESET_TTL_SECONDS = 60 * 60

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function fromHex(hex: string): Uint8Array {
  const normalized = hex.trim().toLowerCase()
  if (normalized.length % 2 !== 0) throw new Error('Invalid hex string length')

  const bytes = new Uint8Array(normalized.length / 2)
  for (let index = 0; index < normalized.length; index += 2) {
    bytes[index / 2] = Number.parseInt(normalized.slice(index, index + 2), 16)
  }
  return bytes
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

async function derivePasswordHash(password: string, saltHex: string, iterations: number): Promise<string> {
  const derived = pbkdf2Sync(password, fromHex(saltHex), iterations, 32, 'sha256')
  return derived.toString('hex')
}

function parsePasswordHash(storedHash: string): {
  scheme: string
  iterations: number
  saltHex: string
  digestHex: string
} {
  const parts = storedHash.split('$')
  if (parts.length !== 4) throw new Error('Invalid stored password hash format')

  return {
    scheme: parts[0],
    iterations: Number.parseInt(parts[1], 10),
    saltHex: parts[2],
    digestHex: parts[3],
  }
}

async function sha256Hex(value: string): Promise<string> {
  return createHash('sha256').update(value).digest('hex')
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') ?? request.headers.get('Authorization')
  if (!header) return null

  const match = header.match(/^Bearer\s+(.+)$/i)
  return match ? match[1].trim() : null
}

export async function hashPassword(password: string): Promise<string> {
  const saltHex = randomBytes(PASSWORD_SALT_BYTES).toString('hex')
  const digestHex = await derivePasswordHash(password, saltHex, PASSWORD_ITERATIONS)
  return `${PASSWORD_SCHEME}$${PASSWORD_ITERATIONS}$${saltHex}$${digestHex}`
}

export async function verifyPassword(password: string, storedHash: string | null): Promise<boolean> {
  if (!storedHash) return false

  try {
    const { scheme, iterations, saltHex, digestHex } = parsePasswordHash(storedHash)
    if (scheme !== PASSWORD_SCHEME) return false
    const candidateDigest = await derivePasswordHash(password, saltHex, iterations)
    return constantTimeEqual(fromHex(candidateDigest), fromHex(digestHex))
  } catch {
    return false
  }
}

export async function createSessionToken(env: Env, accountId: string): Promise<string> {
  const token = randomBytes(32).toString('hex')
  const tokenHash = await sha256Hex(token)
  const now = Math.floor(Date.now() / 1000)
  const expiresAt = now + SESSION_TTL_SECONDS

  await env.DB.prepare(
    `INSERT INTO account_sessions
       (account_id, token_hash, expires_at, last_used_at)
     VALUES (?, ?, ?, ?)`,
  )
    .bind(accountId, tokenHash, expiresAt, now)
    .run()

  return token
}

export async function getSessionAccount(env: Env, request: Request): Promise<SessionAccount | null> {
  const token = extractBearerToken(request)
  if (!token) return null

  const tokenHash = await sha256Hex(token)
  const now = Math.floor(Date.now() / 1000)
  const { results } = await env.DB.prepare(
    `SELECT s.id AS session_id,
            s.account_id,
            s.expires_at,
            a.email,
            a.username,
            a.display_name,
           a.avatar_url,
            a.bio,
            a.timezone,
            a.website_url,
            a.email_verified_at,
            a.telegram_chat_id,
            a.primary_wallet_address,
            a.auth_mode,
            a.created_at,
            a.updated_at
     FROM account_sessions s
     JOIN accounts a ON a.id = s.account_id
     WHERE s.token_hash = ?
       AND s.expires_at >= ?
     LIMIT 1`,
  )
    .bind(tokenHash, now)
    .all<SessionAccount>()

  const sessionAccount = results[0] ?? null
  if (!sessionAccount) return null

  await env.DB.prepare(
    'UPDATE account_sessions SET last_used_at = ? WHERE id = ?',
  )
    .bind(now, sessionAccount.session_id)
    .run()

  return sessionAccount
}

export async function revokeSession(env: Env, request: Request): Promise<void> {
  const token = extractBearerToken(request)
  if (!token) return

  const tokenHash = await sha256Hex(token)
  await env.DB.prepare('DELETE FROM account_sessions WHERE token_hash = ?')
    .bind(tokenHash)
    .run()
}

export async function revokeAllSessionsForAccount(env: Env, accountId: string): Promise<void> {
  await env.DB.prepare('DELETE FROM account_sessions WHERE account_id = ?')
    .bind(accountId)
    .run()
}

export async function createPasswordResetToken(env: Env, accountId: string): Promise<{ token: string; expiresAt: number }> {
  const token = randomBytes(32).toString('hex')
  const tokenHash = await sha256Hex(token)
  const expiresAt = Math.floor(Date.now() / 1000) + PASSWORD_RESET_TTL_SECONDS

  await env.DB.prepare(
    `INSERT INTO account_password_reset_tokens (account_id, token_hash, expires_at)
     VALUES (?, ?, ?)`,
  )
    .bind(accountId, tokenHash, expiresAt)
    .run()

  return { token, expiresAt }
}

export async function getPasswordResetTokenRecord(
  env: Env,
  token: string,
): Promise<{ account_id: string; email: string | null; expires_at: number; used_at: number | null } | null> {
  const tokenHash = await sha256Hex(token)
  const { results } = await env.DB.prepare(
    `SELECT t.account_id, t.expires_at, t.used_at, a.email
     FROM account_password_reset_tokens t
     JOIN accounts a ON a.id = t.account_id
     WHERE t.token_hash = ?
     LIMIT 1`,
  )
    .bind(tokenHash)
    .all<{ account_id: string; email: string | null; expires_at: number; used_at: number | null }>()

  return results[0] ?? null
}

export async function markPasswordResetTokenUsed(env: Env, token: string): Promise<void> {
  const tokenHash = await sha256Hex(token)
  await env.DB.prepare(
    'UPDATE account_password_reset_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL',
  )
    .bind(Math.floor(Date.now() / 1000), tokenHash)
    .run()
}