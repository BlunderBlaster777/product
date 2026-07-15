/**
 * Self-contained HTML/JS test console for hitting every API route without
 * curl or Postman. Served at GET / so the worker's own URL doubles as a
 * shareable test link.
 */
export const TEST_CONSOLE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>DeFi Alert Worker — Test Console</title>
<style>
  body { font-family: -apple-system, sans-serif; max-width: 900px; margin: 40px auto; padding: 0 20px; background: #0d1117; color: #c9d1d9; }
  h1 { font-size: 20px; }
  h2 { font-size: 15px; margin-top: 32px; border-bottom: 1px solid #30363d; padding-bottom: 6px; }
  section { margin-bottom: 16px; }
  label { display: block; font-size: 12px; margin: 8px 0 2px; color: #8b949e; }
  input, select, textarea { width: 100%; box-sizing: border-box; background: #161b22; border: 1px solid #30363d; color: #c9d1d9; padding: 6px 8px; border-radius: 4px; font-family: monospace; font-size: 13px; }
  button { margin-top: 10px; background: #238636; color: white; border: none; padding: 6px 14px; border-radius: 4px; cursor: pointer; font-size: 13px; }
  button:hover { background: #2ea043; }
  pre { background: #161b22; border: 1px solid #30363d; padding: 10px; border-radius: 4px; overflow-x: auto; font-size: 12px; white-space: pre-wrap; word-break: break-all; }
  .row { display: flex; gap: 10px; }
  .row > div { flex: 1; }
</style>
</head>
<body>
<h1>DeFi Alert Worker — Test Console</h1>
<p style="color:#8b949e; font-size:13px;">Hits the live API at this same origin. Responses appear below each form.</p>

<section style="background:#161b22; border:1px solid #30363d; border-radius:4px; padding:10px 14px;">
  <label>API code (operator-only routes — generate with <code>API_SECRET=&lt;seed&gt; node scripts/api-code.mjs</code>)</label>
  <input id="api-code" placeholder="6-digit code" maxlength="6" style="width:140px">
</section>

<h2>Tokens</h2>
<section>
  <button onclick="callApi('GET', '/api/tokens', null, 'tokens-out')">List Tracked Tokens</button>
  <pre id="tokens-out"></pre>
</section>

<h2>Prices</h2>
<section>
  <label>Symbol</label>
  <select id="price-symbol"><option>loading...</option></select>
  <div class="row">
    <div><label>From (optional)</label><input id="price-from" placeholder="2020-01-01"></div>
    <div><label>To (optional)</label><input id="price-to" placeholder="2020-12-31"></div>
  </div>
  <button onclick="callApi('GET', \`/api/prices/\${val('price-symbol')}\` + qs({from: val('price-from'), to: val('price-to')}), null, 'price-out')">Get History</button>
  <button onclick="callApi('GET', \`/api/prices/\${val('price-symbol')}/latest\`, null, 'price-out')">Get Latest</button>
  <pre id="price-out"></pre>
</section>

<h2>Accounts</h2>
<section>
  <label>Email</label>
  <input id="acct-email" placeholder="you@example.com">
  <label>Username</label>
  <input id="acct-username" placeholder="yourname">
  <label>Password</label>
  <input id="acct-password" type="password" placeholder="••••••••">
  <label>Primary wallet (optional)</label>
  <input id="acct-wallet" placeholder="0x...">
  <button onclick="registerAccount()">Register</button>
  <button onclick="loginAccount()">Login</button>
  <button onclick="callAuthedApi('GET', '/api/me', null, 'acct-out')">Get Me</button>
  <pre id="acct-out"></pre>
</section>

<h2>Account Wallets</h2>
<section>
  <label>Account ID</label>
  <input id="acct-id" placeholder="account id from register/login response">
  <label>Wallet to link</label>
  <input id="acct-link-wallet" placeholder="0x...">
  <label>Label (optional)</label>
  <input id="acct-link-label" placeholder="Trading wallet">
  <button onclick="callAuthedApi('GET', \`/api/accounts/\${val('acct-id')}/wallets\`, null, 'acct-wallets-out')">List Linked Wallets</button>
  <button onclick="callAuthedApi('POST', \`/api/accounts/\${val('acct-id')}/wallets\`, {wallet_address: val('acct-link-wallet'), label: val('acct-link-label')}, 'acct-wallets-out')">Link Wallet</button>
  <pre id="acct-wallets-out"></pre>
</section>

<h2>Dashboard</h2>
<section>
  <p style="color:#8b949e; font-size:12px;">Account-scoped summary for monitored wallets, latest protocol risk state, recent alerts, and cached PnL overview.</p>
  <button onclick="callAuthedApi('GET', \`/api/accounts/\${val('acct-id')}/dashboard\`, null, 'dashboard-out')">Get Dashboard</button>
  <pre id="dashboard-out"></pre>
</section>

<h2>P&amp;L</h2>
<section>
  <p style="color:#8b949e; font-size:12px;">Reads cached token and liquidity PnL tables. If your Phase 3 indexer has not populated them yet, these routes return empty structured data instead of failing.</p>
  <button onclick="callAuthedApi('GET', \`/api/accounts/\${val('acct-id')}/pnl/tokens\`, null, 'pnl-out')">Token P&amp;L</button>
  <button onclick="callAuthedApi('GET', \`/api/accounts/\${val('acct-id')}/pnl/liquidity\`, null, 'pnl-out')">Liquidity P&amp;L</button>
  <pre id="pnl-out"></pre>
</section>

<h2>Monitored Wallets</h2>
<section>
  <p style="color:#8b949e; font-size:12px;">Adding requires login (account ID from the Accounts section above) — the wallet is scoped to your session, not whatever's typed here.</p>
  <label>User wallet (legacy label, optional)</label>
  <input id="mw-user" placeholder="0x...">
  <label>Target wallet (to monitor)</label>
  <input id="mw-target" placeholder="0x...">
  <button onclick="callAuthedApi('POST', '/api/wallets', {user_wallet: val('mw-user'), target_wallet: val('mw-target')}, 'mw-out')">Add (uses logged-in account)</button>
  <button onclick="callGatedApi('GET', \`/api/wallets/\${val('mw-user')}\`, null, 'mw-out')">List for user (operator-only)</button>
  <pre id="mw-out"></pre>
</section>

<h2>Wallet Indexer (Token Holdings + PnL)</h2>
<section>
  <p style="color:#8b949e; font-size:12px;">Pulls ERC-20 transfer history via standard Base RPC logs, applies FIFO cost-basis accounting for tokens we have price data for, and refreshes wallet_token_positions. Also runs automatically once daily at 00:20 UTC for every linked/monitored wallet.
    Requires login, and the wallet must be linked to or monitored by your account.</p>
  <label>Wallet to sync</label>
  <input id="sync-wallet" placeholder="0x...">
  <button onclick="callAuthedApi('POST', \`/api/wallets/\${val('sync-wallet')}/sync\`, {}, 'sync-out')">Sync Now</button>
  <pre id="sync-out"></pre>
</section>

<h2>Alert Rules (operator-only)</h2>
<section>
  <label>Monitored wallet ID</label>
  <input id="ar-mwid" placeholder="id from above">
  <div class="row">
    <div><label>Protocol</label><select id="ar-protocol"><option>aave</option><option>morpho</option></select></div>
    <div><label>Threshold (health factor)</label><input id="ar-threshold" value="2.0"></div>
  </div>
  <div class="row">
    <div><label>Severity</label><select id="ar-severity"><option>warning</option><option>danger</option><option>critical</option></select></div>
    <div><label>Delivery</label><select id="ar-delivery"><option>email</option><option>telegram</option><option>both</option></select></div>
  </div>
  <button onclick="callGatedApi('POST', '/api/alert-rules', {monitored_wallet_id: val('ar-mwid'), protocol: val('ar-protocol'), alert_type: 'health_factor', threshold_value: parseFloat(val('ar-threshold')), severity: val('ar-severity'), delivery: val('ar-delivery')}, 'ar-out')">Create Rule</button>
  <button onclick="callGatedApi('GET', \`/api/alert-rules/\${val('ar-mwid')}\`, null, 'ar-out')">List for wallet</button>
  <pre id="ar-out"></pre>
</section>

<h2>Positions & Alert History (operator-only)</h2>
<section>
  <label>Target wallet</label>
  <input id="pos-wallet" placeholder="0x...">
  <button onclick="callGatedApi('GET', \`/api/positions/\${val('pos-wallet')}\`, null, 'pos-out')">Get Positions</button>
  <button onclick="callGatedApi('GET', \`/api/alerts/\${val('pos-wallet')}\`, null, 'pos-out')">Get Alert History</button>
  <pre id="pos-out"></pre>
</section>

<h2>Manual Cron Trigger (operator-only)</h2>
<section>
  <p style="color:#8b949e; font-size:12px;">Runs snapshot + alert engine + price update immediately, instead of waiting for the 5-min schedule. Uses the API code field at the top of the page.</p>
  <button onclick="callGatedApi('POST', '/api/cron/run', null, 'cron-out')">Run Now</button>
  <pre id="cron-out"></pre>
</section>

<script>
let sessionToken = ''

function val(id) { return document.getElementById(id).value }
function qs(params) {
  const entries = Object.entries(params).filter(([, v]) => v)
  if (!entries.length) return ''
  return '?' + new URLSearchParams(entries).toString()
}
async function loadTokenOptions() {
  const select = document.getElementById('price-symbol')
  try {
    const res = await fetch('/api/tokens')
    const tokens = await res.json()
    select.innerHTML = tokens
      .map(t => \`<option value="\${t.symbol}">\${t.symbol} — \${t.name}</option>\`)
      .join('')
  } catch (err) {
    select.innerHTML = '<option value="btc">btc</option>'
  }
}
loadTokenOptions()

async function registerAccount() {
  await callApi('POST', '/api/accounts/register', {
    email: val('acct-email'),
    username: val('acct-username'),
    password: val('acct-password'),
    primary_wallet_address: val('acct-wallet') || undefined,
  }, 'acct-out', true)
}

async function loginAccount() {
  await callApi('POST', '/api/auth/login', {
    identifier: val('acct-email') || val('acct-username'),
    password: val('acct-password'),
  }, 'acct-out', true)
}

async function callApi(method, path, body, outId, captureSession = false) {
  const out = document.getElementById(outId)
  out.textContent = 'Loading...'
  try {
    const opts = { method, headers: {} }
    if (body) {
      opts.headers['Content-Type'] = 'application/json'
      opts.body = JSON.stringify(body)
    }
    const res = await fetch(path, opts)
    const data = await res.json()
    if (captureSession && data.session_token) {
      sessionToken = data.session_token
      if (data.account?.id) document.getElementById('acct-id').value = data.account.id
    }
    out.textContent = res.status + ' ' + path + '\\n' + JSON.stringify(data, null, 2)
  } catch (err) {
    out.textContent = 'Error: ' + err.message
  }
}

async function callAuthedApi(method, path, body, outId) {
  const out = document.getElementById(outId)
  out.textContent = 'Loading...'
  try {
    const opts = { method, headers: {} }
    if (sessionToken) opts.headers['Authorization'] = 'Bearer ' + sessionToken
    if (body) {
      opts.headers['Content-Type'] = 'application/json'
      opts.body = JSON.stringify(body)
    }
    const res = await fetch(path, opts)
    const data = await res.json()
    out.textContent = res.status + ' ' + path + '\n' + JSON.stringify(data, null, 2)
  } catch (err) {
    out.textContent = 'Error: ' + err.message
  }
}

// Operator-only routes — gated by the rotating TOTP code in #api-code.
async function callGatedApi(method, path, body, outId) {
  const out = document.getElementById(outId)
  out.textContent = 'Loading...'
  try {
    const opts = { method, headers: { 'x-api-code': val('api-code') } }
    if (body) {
      opts.headers['Content-Type'] = 'application/json'
      opts.body = JSON.stringify(body)
    }
    const res = await fetch(path, opts)
    const data = await res.json()
    out.textContent = res.status + ' ' + path + '\n' + JSON.stringify(data, null, 2)
  } catch (err) {
    out.textContent = 'Error: ' + err.message
  }
}
</script>
</body>
</html>`
