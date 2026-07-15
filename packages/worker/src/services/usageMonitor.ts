import type { Env } from '../types'

// Cloudflare D1 free tier: 5M row reads + 100K row writes per day.
const DAILY_READ_LIMIT = 5_000_000
const DAILY_WRITE_LIMIT = 100_000
const ALERT_THRESHOLD = 0.6

/**
 * Queries the Cloudflare analytics API for today's D1 row read/write counts
 * and writes a warning into system_kv if either exceeds 60% of the daily
 * free-tier limit. Clears the warning when usage is healthy.
 *
 * The dashboard reads system_kv['usage_alert'] and shows a banner when set.
 * Runs once daily after the price update (10 0 * * * cron).
 */
export async function checkD1Usage(env: Env): Promise<void> {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID
  const apiToken = env.CLOUDFLARE_API_TOKEN

  if (!accountId || !apiToken) {
    console.log('[usage] CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN not set — skipping')
    return
  }

  const today = new Date().toISOString().slice(0, 10)
  const url =
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/analytics` +
    `?since=${today}T00:00:00Z&until=${today}T23:59:59Z`

  let reads = 0
  let writes = 0

  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${apiToken}` },
    })
    if (!res.ok) {
      console.warn(`[usage] analytics API returned ${res.status} — skipping`)
      return
    }
    const data = await res.json() as {
      result?: { totals?: { readRows?: number; writtenRows?: number } }
    }
    reads = data.result?.totals?.readRows ?? 0
    writes = data.result?.totals?.writtenRows ?? 0
  } catch (e) {
    console.warn('[usage] analytics fetch failed:', e)
    return
  }

  console.log(`[usage] D1 today — reads: ${reads.toLocaleString()}, writes: ${writes.toLocaleString()}`)

  const readPct = reads / DAILY_READ_LIMIT
  const writePct = writes / DAILY_WRITE_LIMIT

  if (readPct < ALERT_THRESHOLD && writePct < ALERT_THRESHOLD) {
    // Usage is healthy — clear any previous alert
    await env.DB.prepare(`DELETE FROM system_kv WHERE key = 'usage_alert'`).run()
    return
  }

  const parts: string[] = []
  if (readPct >= ALERT_THRESHOLD) {
    parts.push(`Row reads at ${Math.round(readPct * 100)}% of daily limit (${reads.toLocaleString()} / ${DAILY_READ_LIMIT.toLocaleString()})`)
  }
  if (writePct >= ALERT_THRESHOLD) {
    parts.push(`Row writes at ${Math.round(writePct * 100)}% of daily limit (${writes.toLocaleString()} / ${DAILY_WRITE_LIMIT.toLocaleString()})`)
  }

  const message = `D1 usage warning (${today}): ${parts.join('; ')}. Check for runaway cron activity.`
  console.warn(`[usage] ${message}`)

  await env.DB.prepare(
    `INSERT OR REPLACE INTO system_kv (key, value, updated_at) VALUES ('usage_alert', ?, unixepoch())`,
  ).bind(message).run()
}
