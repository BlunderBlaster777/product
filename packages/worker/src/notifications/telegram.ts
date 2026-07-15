import type { Env } from '../types'

/**
 * Sends a message via the Telegram Bot API. `chatId` is the numeric chat ID
 * a user gets by messaging the bot and hitting /start — captured via the
 * getUpdates polling step in /api/telegram/link.
 */
export async function sendTelegram(chatId: string, text: string, env: Env): Promise<void> {
  const url = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
    }),
  })

  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Telegram error ${res.status}: ${err}`)
  }
}
