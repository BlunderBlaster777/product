import { snapshotAllWallets } from './services/snapshot'
const BASE_CHAIN_ID = 8453
import { runAlertEngine } from './services/alertEngine'
import { updateDailyPrices } from './services/priceUpdater'
import { checkD1Usage } from './services/usageMonitor'
import { syncAllWallets, syncWalletTransactions } from './services/walletIndexer'
import {
  buildAccountProfile,
  createAccount,
  getAccountById,
  getAccountByWallet,
  isValidEmail,
  isValidUsername,
  isAuthorizedAccount,
  linkWalletToAccount,
  listAccountWallets,
  normalizeBio,
  normalizeDisplayName,
  normalizeEmail,
  normalizeAvatarUrl,
  normalizeNullable,
  normalizeTimezone,
  normalizeUsername,
  normalizeWebsiteUrl,
  resolveAccountIdFromWallet,
} from './lib/accounts'
import {
  createPasswordResetToken,
  createSessionToken,
  getPasswordResetTokenRecord,
  getSessionAccount,
  hashPassword,
  markPasswordResetTokenUsed,
  revokeAllSessionsForAccount,
  revokeSession,
  verifyPassword,
} from './lib/auth'
import { sendEmail } from './notifications/email'
import {
  getAccountDashboard,
  getAccountLiquidityPnl,
  getAccountLiquidityPositionHistory,
  getAccountPortfolioHistory,
  getAccountTokenPnl,
  getWalletTokenPnlHistory,
  getWalletTokenLots,
  recordPortfolioSnapshotForAccount,
} from './lib/portfolio'
import { verifyTotp } from './lib/totp'
import { getEffectivePlan, getEffectivePlanCode, listSubscriptionPlans } from './lib/subscriptions'
import { TEST_CONSOLE_HTML } from './testConsole'
import type { Env } from './types'

export type { Env }

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin ?? '*',
    'Access-Control-Allow-Credentials': 'true',
    'Vary': 'Origin',
    'Content-Type': 'application/json',
  }
}

function json(data: unknown, status = 200, origin: string | null = null): Response {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders(origin) })
}

function notFound(): Response {
  return new Response('Not found', { status: 404 })
}

async function shouldQueueWalletSync(env: Env, walletAddress: string): Promise<boolean> {
  const wallet = normalizeWalletAddress(walletAddress)
  const { results } = await env.DB.prepare(
    `SELECT last_synced_at, last_synced_block, sync_status
     FROM wallet_sync_state
     WHERE wallet_address = ? AND chain_id = ?
     LIMIT 1`,
  )
    .bind(wallet, BASE_CHAIN_ID)
    .all<{
      last_synced_at: number | null
      last_synced_block: number | null
      sync_status: string | null
    }>()

  const row = results[0]
  if (!row) return true
  if (row.sync_status === 'running') return false
  return row.last_synced_at == null || row.last_synced_block == null || row.sync_status === 'error'
}

async function queueWalletSync(env: Env, walletAddress: string): Promise<boolean> {
  const wallet = normalizeWalletAddress(walletAddress)
  if (!(await shouldQueueWalletSync(env, wallet))) return false

  await env.DB.prepare(
    `INSERT INTO wallet_sync_state (wallet_address, chain_id, sync_source, sync_status, last_error, updated_at)
     VALUES (?, ?, 'infura', 'running', NULL, ?)
     ON CONFLICT (wallet_address, chain_id) DO UPDATE SET
       sync_status = 'running',
       last_error = NULL,
       updated_at = excluded.updated_at`,
  )
    .bind(wallet, BASE_CHAIN_ID, Math.floor(Date.now() / 1000))
    .run()

  return true
}

async function runWalletSyncForAccount(
  env: Env,
  accountId: string,
  walletAddress: string,
  chainId: number = BASE_CHAIN_ID,
): Promise<void> {
  const wallet = normalizeWalletAddress(walletAddress)
  try {
    await syncWalletTransactions(env, wallet, chainId)
    await recordPortfolioSnapshotForAccount(env, accountId)
  } catch (error) {
    console.error(`Background wallet sync failed for ${wallet} on chain ${chainId}:`, error)
  }
}

async function scheduleWalletSyncForAccount(
  env: Env,
  accountId: string,
  walletAddress: string,
  ctx?: ExecutionContext,
  chainId: number = BASE_CHAIN_ID,
): Promise<void> {
  try {
    if (!(await queueWalletSync(env, walletAddress))) return

    const task = runWalletSyncForAccount(env, accountId, walletAddress, chainId)
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(task)
    } else {
      void task
    }
  } catch (error) {
    console.error(`Failed to schedule background wallet sync for ${walletAddress} on chain ${chainId}:`, error)
  }
}

async function autoQueueAccountWalletSyncs(env: Env, accountId: string, ctx?: ExecutionContext): Promise<void> {
  const wallets = await listAccountWallets(env, accountId)
  for (const wallet of wallets) {
    await scheduleWalletSyncForAccount(env, accountId, wallet.wallet_address, ctx, wallet.chain_id ?? BASE_CHAIN_ID)
  }
}

/**
 * Guards operator-only routes — nothing in the product itself calls these,
 * so they're gated by a rotating TOTP code instead of session auth. Returns
 * a 401 Response to short-circuit with, or null if the code is valid.
 */
async function requireApiCode(env: Env, request: Request): Promise<Response | null> {
  const code = request.headers.get('x-api-code') ?? ''
  if (!(await verifyTotp(env.API_SECRET, code))) {
    return json({ error: 'Unauthorized' }, 401)
  }
  return null
}

function normalizePriceSymbol(rawSymbol: string): string {
  return decodeURIComponent(rawSymbol).trim().toLowerCase()
}

function normalizeWalletAddress(rawWallet: string): string {
  return rawWallet.trim().toLowerCase()
}

const PASSWORD_MIN_LENGTH = 8

function isValidPassword(password?: string): boolean {
  return !!password && password.length >= PASSWORD_MIN_LENGTH
}

function isValidWalletAddress(rawWallet?: string | null): boolean {
  return !!rawWallet && /^0x[a-fA-F0-9]{40}$/.test(rawWallet.trim())
}

function buildResetPasswordUrl(env: Env, token: string): string {
  const baseUrl = env.APP_BASE_URL ?? 'https://defi-alert-frontend.pages.dev'
  const url = new URL('/reset-password', baseUrl)
  url.searchParams.set('token', token)
  return url.toString()
}

function isPasswordResetRecordValid(record: { expires_at: number; used_at: number | null } | null): boolean {
  if (!record) return false
  if (record.used_at) return false
  return record.expires_at >= Math.floor(Date.now() / 1000)
}

export default {
  /**
   * HTTP handler — serves all API routes called by the frontend.
   */
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    const { pathname } = url

    const origin = request.headers.get('Origin')

    // Pre-flight CORS
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          ...corsHeaders(origin),
          'Access-Control-Allow-Methods': 'GET,POST,DELETE,PATCH',
          'Access-Control-Allow-Headers': 'Authorization,Content-Type,x-api-code',
        },
      })
    }

    // Stamp the correct CORS origin on every response so browsers allow
    // credentialed requests (Authorization header) from the frontend origin.
    const addCors = (res: Response): Response => {
      const next = new Response(res.body, res)
      const ch = corsHeaders(origin)
      for (const [k, v] of Object.entries(ch)) next.headers.set(k, v)
      return next
    };


    // GET / — interactive test console (no auth; this is a dev tool, see README)
    if (pathname === '/' && request.method === 'GET') {
      return new Response(TEST_CONSOLE_HTML, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      })
    }

    return addCors(await (async () => { try {

      // GET /api/plans — public subscription plan catalog
      if (pathname === '/api/plans' && request.method === 'GET') {
        return json(await listSubscriptionPlans(env))
      }

      // POST /api/accounts/register — create an account with secure password auth.
      if (pathname === '/api/accounts/register' && request.method === 'POST') {
        const {
          email,
          username,
          password,
          primary_wallet_address,
        } = (await request.json()) as {
          email?: string
          username?: string
          password?: string
          primary_wallet_address?: string
        }

        const normalizedEmail = normalizeEmail(email)
        const normalizedUsername = normalizeUsername(username)
        const normalizedWallet = primary_wallet_address
          ? normalizeWalletAddress(primary_wallet_address)
          : null

        if (!isValidEmail(normalizedEmail)) {
          return json({ error: 'A valid email is required' }, 400)
        }
        if (!isValidPassword(password)) {
          return json({ error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters` }, 400)
        }
        if (normalizedUsername && !isValidUsername(normalizedUsername)) {
          return json({ error: 'Username must be 3-24 characters using lowercase letters, numbers, or underscores' }, 400)
        }
        if (normalizedWallet && !isValidWalletAddress(normalizedWallet)) {
          return json({ error: 'primary_wallet_address must be a valid 42-character 0x address' }, 400)
        }

        const { results: existingAccounts } = await env.DB.prepare(
          `SELECT id FROM accounts
           WHERE email = ? OR (? IS NOT NULL AND username = ?)
           LIMIT 1`,
        )
          .bind(normalizedEmail, normalizedUsername, normalizedUsername)
          .all<{ id: string }>()
        if (existingAccounts.length > 0) {
          return json({ error: 'Account already exists for this email or username' }, 409)
        }

        if (normalizedWallet) {
          const walletAccount = await getAccountByWallet(env, normalizedWallet)
          if (walletAccount) {
            return json({ error: 'Primary wallet is already linked to an account' }, 409)
          }
        }

        const passwordHash = await hashPassword(password!)
        const account = await createAccount(env, {
          email: normalizedEmail!,
          username: normalizedUsername,
          displayName: normalizedUsername,
          passwordHash,
          primaryWalletAddress: normalizedWallet,
        })
        const sessionToken = await createSessionToken(env, account.id)
        if (normalizedWallet) {
          await scheduleWalletSyncForAccount(env, account.id, normalizedWallet, ctx)
        }

        return json({
          account: await buildAccountProfile(env, account),
          session_token: sessionToken,
        }, 201)
      }

      // POST /api/auth/login — authenticate with email/username + password.
      if (pathname === '/api/auth/login' && request.method === 'POST') {
        const { identifier, password } = (await request.json()) as {
          identifier?: string
          password?: string
        }

        const normalizedIdentifier = normalizeNullable(identifier)?.toLowerCase() ?? null
        if (!normalizedIdentifier || !password) {
          return json({ error: 'identifier and password are required' }, 400)
        }

        const { results } = await env.DB.prepare(
          `SELECT id, email, username, display_name, avatar_url, bio, timezone, website_url,
                  email_verified_at, password_hash, telegram_chat_id,
                  primary_wallet_address, auth_mode, created_at, updated_at
           FROM accounts
           WHERE email = ? OR username = ?
           LIMIT 1`,
        )
          .bind(normalizedIdentifier, normalizedIdentifier)
          .all<{
            id: string
            email: string | null
            username: string | null
            display_name: string | null
            avatar_url: string | null
            bio: string | null
            timezone: string | null
            website_url: string | null
            email_verified_at: number | null
            password_hash: string | null
            telegram_chat_id: string | null
            primary_wallet_address: string | null
            auth_mode: 'wallet_only' | 'password' | 'hybrid'
            created_at: number
            updated_at: number
          }>()

        const account = results[0]
        if (!account || !(await verifyPassword(password, account.password_hash))) {
          return json({ error: 'Invalid credentials' }, 401)
        }

        const sessionToken = await createSessionToken(env, account.id)
        const accountProfile = await buildAccountProfile(env, {
          id: account.id,
          email: account.email,
          username: account.username,
          display_name: account.display_name,
          avatar_url: account.avatar_url,
          bio: account.bio,
          timezone: account.timezone,
          website_url: account.website_url,
          email_verified_at: account.email_verified_at,
          telegram_chat_id: account.telegram_chat_id,
          primary_wallet_address: account.primary_wallet_address,
          auth_mode: account.auth_mode,
          created_at: account.created_at,
          updated_at: account.updated_at,
        })
        return json({ account: accountProfile, session_token: sessionToken })
      }

      if (pathname === '/api/auth/forgot-password' && request.method === 'POST') {
        const { email } = (await request.json()) as { email?: string }
        const normalizedEmail = normalizeEmail(email)
        if (!isValidEmail(normalizedEmail)) {
          return json({ error: 'Enter a valid email address' }, 400)
        }

        const { results } = await env.DB.prepare(
          `SELECT id, email, username, display_name
           FROM accounts
           WHERE email = ?
           LIMIT 1`,
        )
          .bind(normalizedEmail)
          .all<{ id: string; email: string | null; username: string | null; display_name: string | null }>()

        const account = results[0] ?? null
        if (account?.id && account.email) {
          try {
            const { token, expiresAt } = await createPasswordResetToken(env, account.id)
            const displayName = account.display_name ?? account.username ?? account.email
            const resetUrl = buildResetPasswordUrl(env, token)
            const expiresInMinutes = Math.max(1, Math.round((expiresAt - Math.floor(Date.now() / 1000)) / 60))

            if (env.RESEND_API_KEY && env.FROM_EMAIL) {
              await sendEmail(
                account.email,
                'Reset your Prime Metrics password',
                [
                  `Hi ${displayName},`,
                  '',
                  'We received a request to reset your Prime Metrics password.',
                  `Use this link within ${expiresInMinutes} minutes:`,
                  resetUrl,
                  '',
                  'If you did not request this, you can ignore this email.',
                ].join('\n'),
                env,
              )
            }
          } catch (error) {
            console.error('Failed to create or send password reset email', error)
          }
        }

        return json({ success: true, message: 'If that email is registered, a password reset link has been sent.' })
      }

      const resetPasswordTokenMatch = pathname.match(/^\/api\/auth\/reset-password\/([a-f0-9]{64})$/)
      if (resetPasswordTokenMatch && request.method === 'GET') {
        const record = await getPasswordResetTokenRecord(env, resetPasswordTokenMatch[1])
        if (!isPasswordResetRecordValid(record)) {
          return json({ valid: false, error: 'This reset link is invalid or has expired.' }, 404)
        }

        return json({ valid: true, expires_at: record!.expires_at })
      }

      if (pathname === '/api/auth/reset-password' && request.method === 'POST') {
        const { token, password } = (await request.json()) as { token?: string; password?: string }
        if (!token || !/^[a-f0-9]{64}$/i.test(token)) {
          return json({ error: 'A valid reset token is required' }, 400)
        }
        if (!isValidPassword(password)) {
          return json({ error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters` }, 400)
        }

        const record = await getPasswordResetTokenRecord(env, token)
        if (!isPasswordResetRecordValid(record)) {
          return json({ error: 'This reset link is invalid or has expired.' }, 400)
        }

        const resetRecord = record!

        const newPasswordHash = await hashPassword(password!)
        const now = Math.floor(Date.now() / 1000)
        const { results } = await env.DB.prepare(
          'SELECT primary_wallet_address FROM accounts WHERE id = ? LIMIT 1',
        )
          .bind(resetRecord.account_id)
          .all<{ primary_wallet_address: string | null }>()
        const primaryWalletAddress = results[0]?.primary_wallet_address ?? null

        await env.DB.prepare(
          'UPDATE accounts SET password_hash = ?, auth_mode = ?, updated_at = ? WHERE id = ?',
        )
          .bind(newPasswordHash, primaryWalletAddress ? 'hybrid' : 'password', now, resetRecord.account_id)
          .run()

        await markPasswordResetTokenUsed(env, token)
        await revokeAllSessionsForAccount(env, resetRecord.account_id)
        return json({ success: true })
      }

      // POST /api/auth/logout — revoke the current session token.
      if (pathname === '/api/auth/logout' && request.method === 'POST') {
        await revokeSession(env, request)
        return json({ success: true })
      }

      // GET /api/me — return the authenticated account profile.
      if (pathname === '/api/me' && request.method === 'GET') {
        const sessionAccount = await getSessionAccount(env, request)
        if (!sessionAccount) return json({ error: 'Unauthorized' }, 401)

        const account = await getAccountById(env, sessionAccount.account_id)
        if (!account) return json({ error: 'Account not found' }, 404)
        return json(await buildAccountProfile(env, account))
      }

      if (pathname === '/api/me/profile' && request.method === 'PATCH') {
        const sessionAccount = await getSessionAccount(env, request)
        if (!sessionAccount) return json({ error: 'Unauthorized' }, 401)

        const { email, username, display_name, avatar_url, bio, timezone, website_url } = (await request.json()) as {
          email?: string
          username?: string
          display_name?: string
          avatar_url?: string
          bio?: string
          timezone?: string
          website_url?: string
        }
        const normalizedEmail = normalizeEmail(email)
        const normalizedUsername = normalizeUsername(username)
        const normalizedDisplayName = normalizeDisplayName(display_name)
        const normalizedAvatarUrl = normalizeAvatarUrl(avatar_url)
        const normalizedBio = normalizeBio(bio)
        const normalizedTimezone = normalizeTimezone(timezone)
        const normalizedWebsiteUrl = normalizeWebsiteUrl(website_url)
        if (!isValidEmail(normalizedEmail) || !isValidUsername(normalizedUsername)) {
          return json({ error: 'A valid email and username are required' }, 400)
        }
        if (avatar_url && !normalizedAvatarUrl) {
          return json({ error: 'avatar_url must be a valid http or https URL' }, 400)
        }
        if (website_url && !normalizedWebsiteUrl) {
          return json({ error: 'website_url must be a valid http or https URL' }, 400)
        }

        const { results: conflicts } = await env.DB.prepare(
          `SELECT id FROM accounts
           WHERE id != ? AND (email = ? OR username = ?)
           LIMIT 1`,
        )
          .bind(sessionAccount.account_id, normalizedEmail, normalizedUsername)
          .all<{ id: string }>()
        if (conflicts.length > 0) {
          return json({ error: 'Email or username is already in use' }, 409)
        }

        const now = Math.floor(Date.now() / 1000)
        await env.DB.prepare(
          `UPDATE accounts
           SET email = ?,
               username = ?,
               display_name = ?,
               avatar_url = ?,
               bio = ?,
               timezone = ?,
               website_url = ?,
               updated_at = ?
           WHERE id = ?`,
        )
          .bind(
            normalizedEmail,
            normalizedUsername,
            normalizedDisplayName,
            normalizedAvatarUrl,
            normalizedBio,
            normalizedTimezone,
            normalizedWebsiteUrl,
            now,
            sessionAccount.account_id,
          )
          .run()

        const account = await getAccountById(env, sessionAccount.account_id)
        if (!account) return json({ error: 'Account not found' }, 404)
        return json(await buildAccountProfile(env, account))
      }

      if (pathname === '/api/me/password' && request.method === 'POST') {
        const sessionAccount = await getSessionAccount(env, request)
        if (!sessionAccount) return json({ error: 'Unauthorized' }, 401)

        const { current_password, new_password } = (await request.json()) as {
          current_password?: string
          new_password?: string
        }
        if (!current_password || !new_password) {
          return json({ error: 'current_password and new_password are required' }, 400)
        }
        if (!isValidPassword(new_password)) {
          return json({ error: `New password must be at least ${PASSWORD_MIN_LENGTH} characters` }, 400)
        }

        const { results } = await env.DB.prepare(
          'SELECT password_hash FROM accounts WHERE id = ? LIMIT 1',
        )
          .bind(sessionAccount.account_id)
          .all<{ password_hash: string | null }>()
        const passwordHash = results[0]?.password_hash ?? null
        if (!(await verifyPassword(current_password, passwordHash))) {
          return json({ error: 'Current password is incorrect' }, 401)
        }

        const newPasswordHash = await hashPassword(new_password)
        const now = Math.floor(Date.now() / 1000)
        await env.DB.prepare(
          'UPDATE accounts SET password_hash = ?, auth_mode = ?, updated_at = ? WHERE id = ?',
        )
          .bind(newPasswordHash, sessionAccount.primary_wallet_address ? 'hybrid' : 'password', now, sessionAccount.account_id)
          .run()

        return json({ success: true })
      }

      const accountDashboardMatch = pathname.match(/^\/api\/accounts\/([^/]+)\/dashboard$/)
      const accountAlertRulesMatch = pathname.match(/^\/api\/accounts\/([^/]+)\/alerts\/rules$/)
      const accountAlertRuleMatch = pathname.match(/^\/api\/accounts\/([^/]+)\/alerts\/rules\/([^/]+)$/)
      const accountAlertHistoryMatch = pathname.match(/^\/api\/accounts\/([^/]+)\/alerts\/history$/)
      const accountTokenPnlMatch = pathname.match(/^\/api\/accounts\/([^/]+)\/pnl\/tokens$/)
      const accountTokenPnlHistoryMatch = pathname.match(/^\/api\/accounts\/([^/]+)\/pnl\/tokens\/([^/]+)\/([^/]+)\/history$/)
      const accountTokenLotsMatch = pathname.match(/^\/api\/accounts\/([^/]+)\/pnl\/tokens\/([^/]+)\/([^/]+)\/lots$/)
      const accountLiquidityPnlMatch = pathname.match(/^\/api\/accounts\/([^/]+)\/pnl\/liquidity$/)
      const accountLiquidityPositionHistoryMatch = pathname.match(/^\/api\/accounts\/([^/]+)\/pnl\/liquidity\/([^/]+)\/history$/)
      const accountPortfolioHistoryMatch = pathname.match(/^\/api\/accounts\/([^/]+)\/portfolio\/history$/)
      const accountWalletsMatch = pathname.match(/^\/api\/accounts\/([^/]+)\/wallets$/)
      const accountMatch = pathname.match(/^\/api\/accounts\/([^/]+)$/)

      if (accountDashboardMatch && request.method === 'GET') {
        const sessionAccount = await getSessionAccount(env, request)
        const accountId = accountDashboardMatch[1]
        if (!isAuthorizedAccount(sessionAccount, accountId)) {
          return json({ error: 'Unauthorized' }, 401)
        }

        await autoQueueAccountWalletSyncs(env, accountId, ctx)

        return json({
          account_id: accountId,
          effective_plan_code: await getEffectivePlanCode(env, accountId),
          ...(await getAccountDashboard(env, accountId)),
        })
      }

      if (accountAlertRulesMatch && request.method === 'GET') {
        const sessionAccount = await getSessionAccount(env, request)
        const accountId = accountAlertRulesMatch[1]
        if (!isAuthorizedAccount(sessionAccount, accountId)) {
          return json({ error: 'Unauthorized' }, 401)
        }

        const { results } = await env.DB.prepare(
          `SELECT ar.id, ar.monitored_wallet_id, mw.target_wallet, ar.protocol, ar.alert_type,
                  ar.threshold_value, ar.severity, ar.delivery, ar.quiet_hours_start, ar.quiet_hours_end
           FROM alert_rules ar
           JOIN monitored_wallets mw ON mw.id = ar.monitored_wallet_id
           WHERE mw.account_id = ?
           ORDER BY mw.created_at DESC, ar.created_at DESC`,
        )
          .bind(accountId)
          .all()

        return json({ account_id: accountId, rows: results })
      }

      if (accountAlertRulesMatch && request.method === 'POST') {
        const sessionAccount = await getSessionAccount(env, request)
        const accountId = accountAlertRulesMatch[1]
        if (!isAuthorizedAccount(sessionAccount, accountId)) {
          return json({ error: 'Unauthorized' }, 401)
        }

        const body = (await request.json()) as {
          monitored_wallet_id?: string
          protocol?: string
          alert_type?: string
          threshold_value?: number
          severity?: string
          delivery?: string
          quiet_hours_start?: number | null
          quiet_hours_end?: number | null
        }
        if (!body.monitored_wallet_id || !body.protocol || !body.alert_type || body.threshold_value == null) {
          return json({ error: 'monitored_wallet_id, protocol, alert_type, and threshold_value are required' }, 400)
        }

        const { results: walletRows } = await env.DB.prepare(
          'SELECT id FROM monitored_wallets WHERE id = ? AND account_id = ? LIMIT 1',
        )
          .bind(body.monitored_wallet_id, accountId)
          .all<{ id: string }>()
        if (walletRows.length === 0) {
          return json({ error: 'Monitored wallet not found for this account' }, 404)
        }

        const id = crypto.randomUUID()
        await env.DB.prepare(
          `INSERT INTO alert_rules
             (id, monitored_wallet_id, protocol, alert_type, threshold_value,
              severity, delivery, quiet_hours_start, quiet_hours_end)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            id,
            body.monitored_wallet_id,
            body.protocol,
            body.alert_type,
            body.threshold_value,
            body.severity ?? 'warning',
            body.delivery ?? 'email',
            body.quiet_hours_start ?? null,
            body.quiet_hours_end ?? null,
          )
          .run()

        return json({ id }, 201)
      }

      if (accountAlertRuleMatch && request.method === 'DELETE') {
        const sessionAccount = await getSessionAccount(env, request)
        const accountId = accountAlertRuleMatch[1]
        const ruleId = accountAlertRuleMatch[2]
        if (!isAuthorizedAccount(sessionAccount, accountId)) {
          return json({ error: 'Unauthorized' }, 401)
        }

        const { results: ruleRows } = await env.DB.prepare(
          `SELECT ar.id
           FROM alert_rules ar
           JOIN monitored_wallets mw ON mw.id = ar.monitored_wallet_id
           WHERE ar.id = ? AND mw.account_id = ?
           LIMIT 1`,
        )
          .bind(ruleId, accountId)
          .all<{ id: string }>()
        if (ruleRows.length === 0) {
          return json({ error: 'Alert rule not found' }, 404)
        }

        await env.DB.prepare('DELETE FROM alert_rules WHERE id = ?').bind(ruleId).run()
        return json({ success: true })
      }

      if (accountAlertHistoryMatch && request.method === 'GET') {
        const sessionAccount = await getSessionAccount(env, request)
        const accountId = accountAlertHistoryMatch[1]
        if (!isAuthorizedAccount(sessionAccount, accountId)) {
          return json({ error: 'Unauthorized' }, 401)
        }

        const { results } = await env.DB.prepare(
          `SELECT ah.id,
                  mw.target_wallet,
                  ar.protocol,
                  ar.alert_type,
                  ar.severity,
                  ar.threshold_value,
                  ah.value_at_trigger,
                  ah.delivered_via,
                  ah.triggered_at
           FROM alert_history ah
           JOIN alert_rules ar ON ar.id = ah.alert_rule_id
           JOIN monitored_wallets mw ON mw.id = ar.monitored_wallet_id
           WHERE mw.account_id = ?
           ORDER BY ah.triggered_at DESC
           LIMIT 100`,
        )
          .bind(accountId)
          .all()

        return json({ account_id: accountId, rows: results })
      }

      if (accountTokenPnlMatch && request.method === 'GET') {
        const sessionAccount = await getSessionAccount(env, request)
        const accountId = accountTokenPnlMatch[1]
        if (!isAuthorizedAccount(sessionAccount, accountId)) {
          return json({ error: 'Unauthorized' }, 401)
        }

        return json({
          account_id: accountId,
          effective_plan_code: await getEffectivePlanCode(env, accountId),
          ...(await getAccountTokenPnl(env, accountId)),
        })
      }

      if (accountTokenPnlHistoryMatch && request.method === 'GET') {
        const sessionAccount = await getSessionAccount(env, request)
        const [, accountId, walletParam, tokenAddress] = accountTokenPnlHistoryMatch
        if (!isAuthorizedAccount(sessionAccount, accountId)) {
          return json({ error: 'Unauthorized' }, 401)
        }

        const wallets = await listAccountWallets(env, accountId)
        const wallet = walletParam.toLowerCase()
        if (!wallets.some((w) => w.wallet_address.toLowerCase() === wallet)) {
          return json({ error: 'Wallet not linked to this account' }, 404)
        }

        return json({
          account_id: accountId,
          wallet_address: wallet,
          token_address: tokenAddress.toLowerCase(),
          ...(await getWalletTokenPnlHistory(env, wallet, tokenAddress)),
        })
      }

      if (accountTokenLotsMatch && request.method === 'GET') {
        const sessionAccount = await getSessionAccount(env, request)
        const [, accountId, walletParam, tokenAddress] = accountTokenLotsMatch
        if (!isAuthorizedAccount(sessionAccount, accountId)) {
          return json({ error: 'Unauthorized' }, 401)
        }

        const wallets = await listAccountWallets(env, accountId)
        const wallet = walletParam.toLowerCase()
        if (!wallets.some((w) => w.wallet_address.toLowerCase() === wallet)) {
          return json({ error: 'Wallet not linked to this account' }, 404)
        }

        return json({
          account_id: accountId,
          wallet_address: wallet,
          token_address: tokenAddress.toLowerCase(),
          ...(await getWalletTokenLots(env, wallet, tokenAddress)),
        })
      }

      if (accountLiquidityPnlMatch && request.method === 'GET') {
        const sessionAccount = await getSessionAccount(env, request)
        const accountId = accountLiquidityPnlMatch[1]
        if (!isAuthorizedAccount(sessionAccount, accountId)) {
          return json({ error: 'Unauthorized' }, 401)
        }

        return json({
          account_id: accountId,
          effective_plan_code: await getEffectivePlanCode(env, accountId),
          ...(await getAccountLiquidityPnl(env, accountId)),
        })
      }

      if (accountLiquidityPositionHistoryMatch && request.method === 'GET') {
        const sessionAccount = await getSessionAccount(env, request)
        const accountId = accountLiquidityPositionHistoryMatch[1]
        const positionId = accountLiquidityPositionHistoryMatch[2]
        if (!isAuthorizedAccount(sessionAccount, accountId)) {
          return json({ error: 'Unauthorized' }, 401)
        }

        return json({
          account_id: accountId,
          position_id: positionId,
          ...(await getAccountLiquidityPositionHistory(env, accountId, positionId)),
        })
      }

      if (accountPortfolioHistoryMatch && request.method === 'GET') {
        const sessionAccount = await getSessionAccount(env, request)
        const accountId = accountPortfolioHistoryMatch[1]
        if (!isAuthorizedAccount(sessionAccount, accountId)) {
          return json({ error: 'Unauthorized' }, 401)
        }

        return json({
          account_id: accountId,
          ...(await getAccountPortfolioHistory(env, accountId)),
        })
      }

      if (accountMatch && request.method === 'GET') {
        const sessionAccount = await getSessionAccount(env, request)
        const accountId = accountMatch[1]
        if (!isAuthorizedAccount(sessionAccount, accountId)) {
          return json({ error: 'Unauthorized' }, 401)
        }

        const account = await getAccountById(env, accountId)
        if (!account) return json({ error: 'Account not found' }, 404)
        const accountProfile = await buildAccountProfile(env, account)
        return json({
          ...accountProfile,
          effective_plan_code: await getEffectivePlanCode(env, accountId),
        })
      }

      if (accountWalletsMatch && request.method === 'GET') {
        const sessionAccount = await getSessionAccount(env, request)
        const accountId = accountWalletsMatch[1]
        if (!isAuthorizedAccount(sessionAccount, accountId)) {
          return json({ error: 'Unauthorized' }, 401)
        }
        return json(await listAccountWallets(env, accountId))
      }

      if (accountWalletsMatch && request.method === 'POST') {
        const sessionAccount = await getSessionAccount(env, request)
        const accountId = accountWalletsMatch[1]
        if (!isAuthorizedAccount(sessionAccount, accountId)) {
          return json({ error: 'Unauthorized' }, 401)
        }

        const { wallet_address, chain_id, label } = (await request.json()) as {
          wallet_address?: string
          chain_id?: number
          label?: string
        }
        if (!wallet_address) return json({ error: 'wallet_address is required' }, 400)

        try {
          const wallet = await linkWalletToAccount(env, accountId, wallet_address, {
            chainId: chain_id,
            label,
          })
          await scheduleWalletSyncForAccount(env, accountId, wallet.wallet_address, ctx, chain_id ?? BASE_CHAIN_ID)
          return json(wallet, 201)
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Unable to link wallet'
          const status = message.includes('Wallet limit reached') ? 403 : 409
          return json({ error: message }, status)
        }
      }

      // POST /api/telegram/webhook — Telegram calls this on every message sent
      // to the bot. We only care about `/start <wallet_address>` deep links,
      // which arrive when a user taps the bot's link from the dashboard.
      if (pathname === '/api/telegram/webhook' && request.method === 'POST') {
        const update = (await request.json()) as {
          message?: { chat: { id: number }; text?: string }
        }
        const text = update.message?.text ?? ''
        const chatId = update.message?.chat.id
        const match = text.match(/^\/start\s+(0x[a-fA-F0-9]{40})$/)

        if (match && chatId) {
          const normalizedWallet = normalizeWalletAddress(match[1])
          const accountId = await resolveAccountIdFromWallet(env, normalizedWallet)
          if (accountId) {
            await env.DB.prepare(
              'UPDATE accounts SET telegram_chat_id = ?, updated_at = ? WHERE id = ?',
            )
              .bind(String(chatId), Math.floor(Date.now() / 1000), accountId)
              .run()
          }
        }
        return json({ ok: true })
      }

      // POST /api/wallets — add a wallet to monitor. Requires login — the
      // wallet is scoped to whichever account the session belongs to, not
      // whatever account_id a caller might put in the request body.
      if (pathname === '/api/wallets' && request.method === 'POST') {
        const sessionAccount = await getSessionAccount(env, request)
        if (!sessionAccount) return json({ error: 'Unauthorized' }, 401)

        const { user_wallet, target_wallet } = (await request.json()) as {
          user_wallet: string
          target_wallet: string
        }
        const normalizedUserWallet = normalizeWalletAddress(user_wallet)
        const normalizedTargetWallet = normalizeWalletAddress(target_wallet)
        const resolvedAccountId = sessionAccount.account_id
        const plan = await getEffectivePlan(env, resolvedAccountId)

        const { results: existingWallets } = await env.DB.prepare(
          `SELECT id FROM monitored_wallets WHERE account_id = ? AND target_wallet = ? LIMIT 1`,
        )
          .bind(resolvedAccountId, normalizedTargetWallet)
          .all<{ id: string }>()
        if (existingWallets[0]) {
          return json({ id: existingWallets[0].id, existing: true })
        }

        const { results: walletCounts } = await env.DB.prepare(
          `SELECT COUNT(*) AS count FROM monitored_wallets WHERE account_id = ?`,
        )
          .bind(resolvedAccountId)
          .all<{ count: number }>()
        const currentWalletCount = Number(walletCounts[0]?.count ?? 0)
        if (currentWalletCount >= plan.walletLimit) {
          return json(
            {
              error: 'Wallet limit reached for current plan',
              plan_code: plan.code,
              wallet_limit: plan.walletLimit,
            },
            403,
          )
        }

        const id = crypto.randomUUID()
        await env.DB.prepare(
          'INSERT INTO monitored_wallets (id, user_wallet, target_wallet, account_id) VALUES (?, ?, ?, ?)',
        )
          .bind(id, normalizedUserWallet, normalizedTargetWallet, resolvedAccountId)
          .run()
        return json({ id })
      }

      // GET /api/wallets/:userWallet — list wallets monitored by a user.
      // Operator-only (nothing in the product calls this; use the
      // session-scoped dashboard endpoint instead).
      const walletsMatch = pathname.match(/^\/api\/wallets\/(.+)$/)
      if (walletsMatch && request.method === 'GET') {
        const unauthorizedWalletsGet = await requireApiCode(env, request)
        if (unauthorizedWalletsGet) return unauthorizedWalletsGet
        const normalizedScope = walletsMatch[1].startsWith('0x')
          ? normalizeWalletAddress(walletsMatch[1])
          : walletsMatch[1]
        const { results } = await env.DB.prepare(
          'SELECT * FROM monitored_wallets WHERE user_wallet = ? OR account_id = ?',
        )
          .bind(normalizedScope, normalizedScope)
          .all()
        return json(results)
      }

      // POST /api/wallets/:wallet/sync — manually trigger the transaction
      // indexer for one wallet (token holdings + FIFO PnL). Same wallets are
      // also synced automatically once daily via cron. Requires login, and
      // the wallet must actually be linked to or monitored by your account
      // — otherwise anyone could spend your CoinGecko/RPC quota syncing
      // arbitrary addresses.
      const walletSyncMatch = pathname.match(/^\/api\/wallets\/(.+)\/sync$/)
      if (walletSyncMatch && request.method === 'POST') {
        const sessionAccount = await getSessionAccount(env, request)
        if (!sessionAccount) return json({ error: 'Unauthorized' }, 401)

        const normalizedWallet = normalizeWalletAddress(walletSyncMatch[1])
        // Fetch the wallet's chain_id (returns the first matching row from linked or monitored wallets)
        const { results: owned } = await env.DB.prepare(
          `SELECT chain_id FROM account_wallets WHERE account_id = ? AND wallet_address = ?
           UNION
           SELECT ? AS chain_id FROM monitored_wallets WHERE account_id = ? AND target_wallet = ?
           LIMIT 1`,
        )
          .bind(sessionAccount.account_id, normalizedWallet, BASE_CHAIN_ID, sessionAccount.account_id, normalizedWallet)
          .all<{ chain_id: number }>()
        if (owned.length === 0) {
          return json({ error: 'Wallet is not linked to or monitored by your account' }, 403)
        }
        const syncChainId = owned[0]?.chain_id ?? BASE_CHAIN_ID

        await syncWalletTransactions(env, normalizedWallet, syncChainId)
        await recordPortfolioSnapshotForAccount(env, sessionAccount.account_id)
        return json({ success: true, wallet_address: normalizedWallet, synced_at: new Date().toISOString() })
      }

      // POST /api/alert-rules — create an alert rule. Operator-only;
      // nothing in the frontend creates rules through this route yet.
      if (pathname === '/api/alert-rules' && request.method === 'POST') {
        const unauthorizedRulesPost = await requireApiCode(env, request)
        if (unauthorizedRulesPost) return unauthorizedRulesPost
        const body = (await request.json()) as {
          monitored_wallet_id: string
          protocol: string
          alert_type: string
          threshold_value: number
          severity?: string
          delivery?: string
          quiet_hours_start?: number | null
          quiet_hours_end?: number | null
        }
        const id = crypto.randomUUID()
        await env.DB.prepare(
          `INSERT INTO alert_rules
             (id, monitored_wallet_id, protocol, alert_type, threshold_value,
              severity, delivery, quiet_hours_start, quiet_hours_end)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            id,
            body.monitored_wallet_id,
            body.protocol,
            body.alert_type,
            body.threshold_value,
            body.severity ?? 'warning',
            body.delivery ?? 'email',
            body.quiet_hours_start ?? null,
            body.quiet_hours_end ?? null,
          )
          .run()
        return json({ id })
      }

      // GET /api/alert-rules/:monitoredWalletId — list rules for a wallet
      const rulesMatch = pathname.match(/^\/api\/alert-rules\/(.+)$/)
      if (rulesMatch && request.method === 'GET') {
        const unauthorizedRulesGet = await requireApiCode(env, request)
        if (unauthorizedRulesGet) return unauthorizedRulesGet
        const { results } = await env.DB.prepare(
          'SELECT * FROM alert_rules WHERE monitored_wallet_id = ?',
        )
          .bind(rulesMatch[1])
          .all()
        return json(results)
      }

      // DELETE /api/alert-rules/:ruleId
      if (rulesMatch && request.method === 'DELETE') {
        const unauthorizedRulesDelete = await requireApiCode(env, request)
        if (unauthorizedRulesDelete) return unauthorizedRulesDelete
        await env.DB.prepare('DELETE FROM alert_rules WHERE id = ?')
          .bind(rulesMatch[1])
          .run()
        return json({ success: true })
      }

      // GET /api/positions/:wallet — latest snapshots for a wallet.
      // Operator-only (the dashboard reads this via the session-scoped
      // /api/accounts/:id/dashboard route instead).
      const posMatch = pathname.match(/^\/api\/positions\/(.+)$/)
      if (posMatch && request.method === 'GET') {
        const unauthorizedPositions = await requireApiCode(env, request)
        if (unauthorizedPositions) return unauthorizedPositions
        const { results } = await env.DB.prepare(
          `SELECT protocol, health_factor, collateral_usd, debt_usd, snapshot_at
           FROM protocol_snapshots
           WHERE wallet_address = ?
           ORDER BY snapshot_at DESC LIMIT 20`,
        )
          .bind(posMatch[1])
          .all()
        return json(results)
      }

      // GET /api/alerts/:wallet — alert history for a wallet (operator-only,
      // same reasoning as /api/positions above)
      const alertsMatch = pathname.match(/^\/api\/alerts\/(.+)$/)
      if (alertsMatch && request.method === 'GET') {
        const unauthorizedAlerts = await requireApiCode(env, request)
        if (unauthorizedAlerts) return unauthorizedAlerts
        const { results } = await env.DB.prepare(
          `SELECT ah.id, ah.triggered_at, ah.value_at_trigger, ah.delivered_via,
                  ar.protocol, ar.alert_type, ar.severity, ar.threshold_value
           FROM alert_history ah
           JOIN alert_rules ar ON ah.alert_rule_id = ar.id
           JOIN monitored_wallets mw ON ar.monitored_wallet_id = mw.id
           WHERE mw.target_wallet = ?
           ORDER BY ah.triggered_at DESC LIMIT 50`,
        )
          .bind(alertsMatch[1])
          .all()
        return json(results)
      }

      // GET /api/tokens — registry of every tracked token + which canonical
      // asset it counts toward (e.g. cbbtc -> btc) and where its price comes from
      if (pathname === '/api/tokens' && request.method === 'GET') {
        const { results } = await env.PRICE_DB.prepare(
          'SELECT symbol, name, canonical_symbol, source, base_address FROM tokens ORDER BY symbol',
        ).all()
        return json(results)
      }

      // GET /api/prices/:symbol — full daily price history
      // Optional ?from=YYYY-MM-DD&to=YYYY-MM-DD to bound the range.
      const pricesMatch = pathname.match(/^\/api\/prices\/([^/]+)$/)
      if (pricesMatch && request.method === 'GET') {
        const symbol = normalizePriceSymbol(pricesMatch[1])
        const from = url.searchParams.get('from') ?? '2020-01-01'
        const to = url.searchParams.get('to') ?? '9999-12-31'
        const { results } = await env.PRICE_DB.prepare(
          `SELECT price_date, price_usd FROM token_prices
           WHERE token_symbol = ? AND price_date >= ? AND price_date <= ?
           ORDER BY price_date ASC`,
        )
          .bind(symbol, from, to)
          .all()
        return json(results)
      }

      // GET /api/prices/:symbol/latest — most recent stored price
      const latestMatch = pathname.match(/^\/api\/prices\/([^/]+)\/latest$/)
      if (latestMatch && request.method === 'GET') {
        const symbol = normalizePriceSymbol(latestMatch[1])
        const { results } = await env.PRICE_DB.prepare(
          `SELECT price_date, price_usd FROM token_prices
           WHERE token_symbol = ? ORDER BY price_date DESC LIMIT 1`,
        )
          .bind(symbol)
          .all()
        if (!results.length) return json({ error: 'Not found' }, 404)
        return json(results[0])
      }

      // POST /api/cron/run — manual trigger, gated by a 60s-rotating TOTP
      // code (x-api-code header). The actual scheduled cron triggers
      // (scheduled() below) bypass this entirely — they're invoked directly
      // by the Workers runtime, never over HTTP, so they're unaffected.
      if (pathname === '/api/cron/run' && request.method === 'POST') {
        const unauthorized = await requireApiCode(env, request)
        if (unauthorized) return unauthorized
        await snapshotAllWallets(env)
        await runAlertEngine(env)
        await updateDailyPrices(env)
        await syncAllWallets(env)
        return json({ success: true, ran_at: new Date().toISOString() })
      }

      return notFound()
    } catch (err) {
      if (err instanceof Error) {
        console.error('worker request failed', {
          method: request.method,
          pathname,
          message: err.message,
          stack: err.stack,
        })
      } else {
        console.error('worker request failed', {
          method: request.method,
          pathname,
          error: err,
        })
      }
      return json({ error: 'Internal server error' }, 500)
    } })())
  },

  /**
   * Cron handler — three schedules registered in wrangler.toml [triggers]:
   * every 5 minutes (wallet alerts + a near-live price/position refresh),
   * 00:10 UTC daily (a redundant belt-and-suspenders price refresh), and
   * 00:20 UTC daily (wallet transaction indexer — runs after prices are fresh).
   */
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      (async () => {
        if (controller.cron === '10 0 * * *') {
          console.log('[cron] daily price update starting')
          await updateDailyPrices(env)
          console.log('[cron] daily price update done')
          await checkD1Usage(env)
          return
        }

        if (controller.cron === '20 0 * * *') {
          console.log('[cron] wallet indexer starting')
          await syncAllWallets(env)
          console.log('[cron] wallet indexer done')
          return
        }

        // */5 — health factor snapshots + alert engine only (no price writes)
        console.log('[cron] snapshot + alert engine starting')
        await snapshotAllWallets(env)
        await runAlertEngine(env)
        console.log('[cron] done')
      })(),
    )
  },
} satisfies ExportedHandler<Env>
