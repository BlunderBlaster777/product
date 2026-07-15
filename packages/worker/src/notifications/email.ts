import type { Env } from '../types'

/**
 * Sends a plain-text email via the Resend API.
 * All credentials come from the `Env` binding — not `process.env`.
 */
export async function sendEmail(
  to: string,
  subject: string,
  text: string,
  env: Env,
): Promise<void> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.FROM_EMAIL,
      to,
      subject,
      text,
    }),
  })

  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Resend error ${res.status}: ${err}`)
  }
}
