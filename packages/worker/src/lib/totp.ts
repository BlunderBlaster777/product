/**
 * RFC 6238 TOTP, implemented on Web Crypto (no Node APIs — must run on
 * Workers). Gates every operator-only endpoint — routes nothing in the
 * product itself calls, only meant to be hit manually or from a trusted
 * script holding the seed. Instead of a static shared secret sitting in a
 * header forever, the caller proves it holds the seed by producing the
 * code that's only valid for the current 60s window. A leaked header value
 * (e.g. in a proxy log) is useless a minute later instead of being a
 * permanent skeleton key.
 *
 * This can't protect routes the public frontend itself must call (login,
 * dashboard, wallet sync) — there's no way to embed a secret in shipped
 * client JS without exposing it to anyone who opens dev tools. Those
 * routes are protected by session-token auth + ownership checks instead.
 */

const STEP_SECONDS = 60
const WINDOW = 1 // tolerate ±1 step of clock drift between caller and Worker

function base32Decode(input: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const clean = input.toUpperCase().replace(/=+$/, '')
  let bits = ''
  for (const char of clean) {
    const val = alphabet.indexOf(char)
    if (val === -1) continue
    bits += val.toString(2).padStart(5, '0')
  }
  const bytes = new Uint8Array(Math.floor(bits.length / 8))
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2)
  }
  return bytes
}

async function hotp(keyBytes: Uint8Array, counter: number): Promise<string> {
  const counterBytes = new Uint8Array(8)
  let c = BigInt(counter)
  for (let i = 7; i >= 0; i--) {
    counterBytes[i] = Number(c & 0xffn)
    c >>= 8n
  }

  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, counterBytes))

  const offset = sig[sig.length - 1] & 0xf
  const code =
    ((sig[offset] & 0x7f) << 24) | ((sig[offset + 1] & 0xff) << 16) | ((sig[offset + 2] & 0xff) << 8) | (sig[offset + 3] & 0xff)
  return (code % 1_000_000).toString().padStart(6, '0')
}

export async function verifyTotp(base32Secret: string, code: string): Promise<boolean> {
  if (!/^\d{6}$/.test(code)) return false
  const keyBytes = base32Decode(base32Secret)
  const counter = Math.floor(Date.now() / 1000 / STEP_SECONDS)
  for (let i = -WINDOW; i <= WINDOW; i++) {
    const expected = await hotp(keyBytes, counter + i)
    if (expected === code) return true
  }
  return false
}
