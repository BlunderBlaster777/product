import type { Env } from '../types'

/**
 * Posts to a Slack Incoming Webhook. Used as an internal test/ops channel
 * mirroring every alert as it fires — not part of the per-user delivery
 * system (that's Telegram/email). No-ops if SLACK_WEBHOOK_URL isn't set.
 */
export async function sendSlack(text: string, env: Env): Promise<void> {
  if (!env.SLACK_WEBHOOK_URL) return

  const res = await fetch(env.SLACK_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  })

  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Slack webhook error ${res.status}: ${err}`)
  }
}
