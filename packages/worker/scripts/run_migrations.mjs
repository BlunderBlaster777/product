import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const mode = process.argv.includes('--remote') ? '--remote' : '--local'
const target = process.argv.includes('--prices') ? 'prices' : 'user'
const cwd = process.cwd()
const targetConfig = {
  user: {
    migrationsDir: join(cwd, 'migrations'),
    migrationsSubdir: 'migrations',
    databaseName: 'defi-alerts-db',
  },
  prices: {
    migrationsDir: join(cwd, 'migrations-prices'),
    migrationsSubdir: 'migrations-prices',
    databaseName: 'prime-metrics-prices',
  },
}[target]
const { migrationsDir, migrationsSubdir, databaseName } = targetConfig
const wranglerEntrypoint = join(cwd, 'node_modules', 'wrangler', 'bin', 'wrangler.js')

function executeWrangler(args) {
  const result = spawnSync(process.execPath, [wranglerEntrypoint, 'd1', 'execute', databaseName, mode, '--yes', '--json', ...args], {
    cwd,
    encoding: 'utf8',
  })

  if (result.error) {
    throw result.error
  }

  if (result.status !== 0) {
    const details = [result.stdout, result.stderr].filter(Boolean).join('\n').trim()
    throw new Error(details || `Wrangler exited with status ${result.status}`)
  }

  return result.stdout.trim()
}

function executeJson(command) {
  const stdout = executeWrangler(['--command', command.trim()])

  return JSON.parse(stdout)
}

function executeFile(filePath) {
  executeWrangler(['--file', filePath])
}

function checksumFor(filePath) {
  const content = readFileSync(filePath)
  return createHash('sha256').update(content).digest('hex')
}

function getFirstResultRows(response) {
  return Array.isArray(response) && response[0]?.results ? response[0].results : []
}

function initializeMigrationTable() {
  executeJson(`
    CREATE TABLE IF NOT EXISTS _schema_migrations (
      filename TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at INTEGER NOT NULL DEFAULT (unixepoch())
    )
  `)
}

function getAppliedMigrations() {
  const response = executeJson(
    'SELECT filename, checksum FROM _schema_migrations ORDER BY filename ASC',
  )
  return new Map(
    getFirstResultRows(response).map((row) => [row.filename, row.checksum]),
  )
}

function quote(value) {
  return `'${value.replace(/'/g, "''")}'`
}

function markMigrationApplied(filename, checksum) {
  executeJson(
    `INSERT OR REPLACE INTO _schema_migrations (filename, checksum, applied_at)
     VALUES (${quote(filename)}, ${quote(checksum)}, unixepoch())`,
  )
}

function getColumns(tableName) {
  const response = executeJson(`PRAGMA table_info(${tableName})`)
  return new Set(getFirstResultRows(response).map((row) => row.name))
}

function getTableNames() {
  const response = executeJson(
    "SELECT name FROM sqlite_master WHERE type = 'table'",
  )
  return new Set(getFirstResultRows(response).map((row) => row.name))
}

function detectExistingMigrations(migrationFiles) {
  if (target === 'prices') {
    const tables = getTableNames()
    const tokenColumns = tables.has('tokens') ? getColumns('tokens') : new Set()
    const assetMetadataColumns = tables.has('asset_metadata') ? getColumns('asset_metadata') : new Set()

    const detectors = {
      '001_prices_schema.sql': () =>
        tables.has('tokens') &&
        tables.has('token_prices') &&
        tables.has('known_pools') &&
        tables.has('pool_daily_state') &&
        tables.has('pool_derived_token_prices') &&
        tokenColumns.has('base_address') &&
        assetMetadataColumns.has('logo_url'),
    }

    for (const file of migrationFiles) {
      const detector = detectors[file]
      if (detector && detector()) {
        markMigrationApplied(file, checksumFor(join(migrationsDir, file)))
      }
    }
    return
  }

  const tables = getTableNames()
  const userColumns = tables.has('users') ? getColumns('users') : new Set()
  const tokenColumns = tables.has('tokens') ? getColumns('tokens') : new Set()
  const monitoredWalletColumns = tables.has('monitored_wallets')
    ? getColumns('monitored_wallets')
    : new Set()
  const userSubscriptionColumns = tables.has('user_subscriptions')
    ? getColumns('user_subscriptions')
    : new Set()
  const subscriptionPaymentColumns = tables.has('subscription_payments')
    ? getColumns('subscription_payments')
    : new Set()
  const accountColumns = tables.has('accounts') ? getColumns('accounts') : new Set()

  const detectors = {
    '001_init.sql': () => tables.has('users') && tables.has('monitored_wallets') && tables.has('alert_rules'),
    '002_token_prices.sql': () => tables.has('token_prices'),
    '003_token_registry.sql': () => tables.has('tokens'),
    '004_pnl_tracker.sql': () => tables.has('wallet_token_positions') && tables.has('asset_metadata'),
    '005_token_base_addresses.sql': () => tokenColumns.has('base_address'),
    '006_account_subscriptions.sql': () =>
      tables.has('subscription_plans') &&
      tables.has('user_subscriptions') &&
      tables.has('subscription_payments') &&
      userColumns.has('username') &&
      userColumns.has('password_hash'),
    '007_account_identity.sql': () =>
      tables.has('accounts') &&
      tables.has('account_wallets') &&
      tables.has('account_sessions') &&
      userColumns.has('account_id') &&
      monitoredWalletColumns.has('account_id') &&
      userSubscriptionColumns.has('account_id') &&
      subscriptionPaymentColumns.has('account_id'),
    '009_account_profiles_and_resets.sql': () =>
      accountColumns.has('display_name') &&
      accountColumns.has('bio') &&
      accountColumns.has('timezone') &&
      accountColumns.has('website_url') &&
      accountColumns.has('email_verified_at') &&
      tables.has('account_password_reset_tokens'),
    '010_profile_media_and_token_logos.sql': () =>
      accountColumns.has('avatar_url') &&
      getColumns('asset_metadata').has('logo_url'),
  }

  for (const file of migrationFiles) {
    const detector = detectors[file]
    if (detector && detector()) {
      markMigrationApplied(file, checksumFor(join(migrationsDir, file)))
    }
  }
}

const migrationFiles = readdirSync(migrationsDir)
  .filter((file) => /^\d+_.*\.sql$/.test(file))
  .sort((left, right) => left.localeCompare(right))

if (!migrationFiles.length) {
  console.error('No migration files found.')
  process.exit(1)
}

initializeMigrationTable()

let appliedMigrations = getAppliedMigrations()
if (!appliedMigrations.size) {
  detectExistingMigrations(migrationFiles)
  appliedMigrations = getAppliedMigrations()
}

for (const file of migrationFiles) {
  const filePath = join(migrationsDir, file)
  const checksum = checksumFor(filePath)
  const appliedChecksum = appliedMigrations.get(file)

  if (appliedChecksum === checksum) {
    console.log(`Skipping ${file} (${mode}) — already applied.`)
    continue
  }

  if (appliedChecksum && appliedChecksum !== checksum) {
    console.error(`Migration checksum mismatch for ${file}. Refusing to continue.`)
    process.exit(1)
  }

  console.log(`Applying ${file} (${mode})...`)
  try {
    executeFile(`${migrationsSubdir}/${file}`)
    markMigrationApplied(file, checksum)
  } catch (error) {
    console.error(String(error))
    process.exit(1)
  }

  appliedMigrations.set(file, checksum)
}

console.log(`Applied ${migrationFiles.length} ${target} migrations.`)