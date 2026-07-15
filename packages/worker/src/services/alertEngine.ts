import { sendTelegram } from '../notifications/telegram'
import { sendEmail } from '../notifications/email'
import { sendSlack } from '../notifications/slack'
import { getEffectivePlanCode } from '../lib/subscriptions'
import type { AlertRuleRow, Env, Severity } from '../types'

const RATE_LIMIT_SECONDS = 30 * 60 // 30 min cool-down per rule

/**
 * Reads every alert rule, checks the most recent snapshot for its wallet+protocol,
 * and fires notifications when a threshold is breached (subject to rate limiting
 * and quiet-hour suppression).
 */
export async function runAlertEngine(env: Env): Promise<void> {
  const { results: rules } = await env.DB.prepare(
    `SELECT ar.*, mw.target_wallet,
            mw.user_wallet,
            mw.account_id,
            a.email AS email,
            a.telegram_chat_id AS telegram_chat_id
     FROM alert_rules ar
     JOIN monitored_wallets mw ON ar.monitored_wallet_id = mw.id
     LEFT JOIN accounts a ON mw.account_id = a.id`,
  ).all<AlertRuleRow>()

  const now = Math.floor(Date.now() / 1000)
  const planCache = new Map<string, string>()

  for (const rule of rules) {
    const planScope = rule.account_id ?? rule.user_wallet
    let planCode = planCache.get(planScope)
    if (!planCode) {
      planCode = await getEffectivePlanCode(env, planScope, now)
      planCache.set(planScope, planCode)
    }
    if (planCode === 'free') continue

    const { results: snapshots } = await env.DB.prepare(
      `SELECT health_factor FROM protocol_snapshots
       WHERE wallet_address = ? AND protocol = ?
       ORDER BY snapshot_at DESC LIMIT 1`,
    )
      .bind(rule.target_wallet, rule.protocol)
      .all<{ health_factor: number }>()

    const snapshot = snapshots[0]
    if (!snapshot) continue

    const message = buildMessage(rule, snapshot.health_factor)
    if (!message) continue

    // Rate-limit: skip if this same rule fired in the last 30 min.
    const cooldownCutoff = now - RATE_LIMIT_SECONDS
    const { results: recent } = await env.DB.prepare(
      `SELECT id FROM alert_history
       WHERE alert_rule_id = ? AND triggered_at > ? LIMIT 1`,
    )
      .bind(rule.id, cooldownCutoff)
      .all<{ id: string }>()
    if (recent.length > 0) continue

    // Quiet hours: downgrade Telegram to email for non-critical alerts.
    const utcHour = new Date().getUTCHours()
    const inQuietHours =
      rule.quiet_hours_start != null &&
      rule.quiet_hours_end != null &&
      utcHour >= rule.quiet_hours_start &&
      utcHour < rule.quiet_hours_end

    const effective: typeof rule.delivery =
      inQuietHours && rule.severity !== 'critical' ? 'email' : rule.delivery

    // Each channel is independent — a failure in one (e.g. an unset/invalid
    // API key) must not block the others from delivering.
    if (effective === 'telegram' || effective === 'both') {
      if (rule.telegram_chat_id) {
        await sendTelegram(rule.telegram_chat_id, message, env).catch((err) =>
          console.error('Telegram delivery failed:', err),
        )
      }
    }
    if (effective === 'email' || effective === 'both') {
      if (rule.email) {
        await sendEmail(rule.email, alertSubject(rule.severity), message, env).catch((err) =>
          console.error('Email delivery failed:', err),
        )
      }
    }

    await sendSlack(`[${rule.target_wallet}] ${message}`, env).catch((err) =>
      console.error('Slack delivery failed:', err),
    )

    await env.DB.prepare(
      `INSERT INTO alert_history
         (alert_rule_id, value_at_trigger, delivered_via, delivered_at)
       VALUES (?, ?, ?, ?)`,
    )
      .bind(rule.id, snapshot.health_factor, effective, now)
      .run()
  }
}

function buildMessage(rule: AlertRuleRow, healthFactor: number): string | null {
  if (rule.alert_type === 'health_factor' && healthFactor <= rule.threshold_value) {
    return (
      `${rule.severity.toUpperCase()}: Your ${rule.protocol.toUpperCase()} health factor is ` +
      `${healthFactor.toFixed(3)} — below your threshold of ${rule.threshold_value}. ` +
      `Risk of liquidation. Check your position immediately.`
    )
  }
  return null
}

function alertSubject(severity: Severity): string {
  const prefix: Record<Severity, string> = {
    warning: 'Warning',
    danger: 'Danger',
    critical: 'CRITICAL',
  }
  return `Prime Metrics: ${prefix[severity]} — Health Factor Threshold Breached`
}
