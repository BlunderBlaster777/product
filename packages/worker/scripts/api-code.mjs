#!/usr/bin/env node
// Prints the current 60s-rotating TOTP code for every operator-only
// endpoint (manual cron trigger, legacy /api/users, alert-rules, etc).
// Usage: API_SECRET=<base32 seed> node scripts/api-code.mjs

import { createHmac } from 'node:crypto'

const STEP_SECONDS = 60

const secret = process.env.API_SECRET
if (!secret) {
  console.error('Set API_SECRET (the same base32 seed stored as the Worker secret) and re-run.')
  process.exit(1)
}

function base32Decode(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const clean = input.toUpperCase().replace(/=+$/, '')
  let bits = ''
  for (const char of clean) {
    const val = alphabet.indexOf(char)
    if (val === -1) continue
    bits += val.toString(2).padStart(5, '0')
  }
  const bytes = Buffer.alloc(Math.floor(bits.length / 8))
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2)
  return bytes
}

function hotp(keyBytes, counter) {
  const counterBuf = Buffer.alloc(8)
  counterBuf.writeBigUInt64BE(BigInt(counter))
  const hmac = createHmac('sha1', keyBytes).update(counterBuf).digest()
  const offset = hmac[hmac.length - 1] & 0xf
  const code =
    ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff)
  return (code % 1_000_000).toString().padStart(6, '0')
}

const keyBytes = base32Decode(secret)
const nowSec = Math.floor(Date.now() / 1000)
const counter = Math.floor(nowSec / STEP_SECONDS)
const code = hotp(keyBytes, counter)
const secondsLeft = STEP_SECONDS - (nowSec % STEP_SECONDS)

console.log(code)
console.error(`(valid for ~${secondsLeft}s)`)
