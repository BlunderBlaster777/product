/**
 * ERC-20 transfer history fetcher with two strategies:
 *
 * 1. Alchemy (when ALCHEMY_BASE_RPC_URL is set): uses alchemy_getAssetTransfers
 *    which traces internal value flows through DEX routers, aggregators, and
 *    DeFi protocols — the only way to correctly capture swaps where the wallet
 *    is msg.sender but not the Transfer event from/to.  Paginates via pageKey
 *    so there is no block-range limit.
 *
 * 2. Infura / public RPC fallback: uses eth_getLogs with topic filtering.
 *    Only captures transfers where the wallet is the direct Transfer from/to,
 *    so it misses most DEX trades. Still used for NFT (LP position) discovery
 *    since those are scoped to specific contract addresses.
 *
 * Design constraints:
 *   - Infura free tier: max 10,000 blocks per eth_getLogs call.
 *   - Workers: subrequest budget means we batch HTTP calls.
 *   - Progressive sync: cursor stored in wallet_sync_state; each run advances
 *     MAX_BLOCKS_PER_RUN blocks (Infura path) or fetches all pages since the
 *     last synced block (Alchemy path).
 */
import type { Env } from '../types'
import { getChainConfig } from '../lib/chains'

// ─── Public interface ─────────────────────────────────────────────────────────

export interface RawAssetTransfer {
  uniqueId: string
  hash: string
  blockNum: string        // hex string e.g. "0x2b9d9a0"
  from: string
  to: string
  value: number | null   // decoded float (Alchemy provides this directly)
  asset: string | null   // symbol string e.g. "USDC"
  rawContract: { address: string | null; decimal: string | null; value: string | null }
  metadata?: { blockTimestamp?: string }
  erc721TokenId?: string
}

// ─── Constants ────────────────────────────────────────────────────────────────

const BLOCK_CHUNK       = 9_900          // max blocks per eth_getLogs (Infura cap = 10K)
const LOGS_BATCH_SIZE   = 10             // eth_getLogs calls per HTTP batch
const BLOCKS_BATCH_SIZE = 20             // eth_getBlockByNumber calls per HTTP batch
const MAX_BLOCKS_PER_RUN = 2_000_000    // Infura path: advance at most this many blocks per run

// Alchemy: fetch at most this many pages per run to stay within Worker CPU time.
// Each page = up to 1000 transfers, 150 CU. 30 pages = 30K transfers, 4500 CU/wallet/run.
const ALCHEMY_MAX_PAGES = 30

// Kept for backwards-compat; callers should prefer getChainRpcFallbacks(chainId, env).
const PUBLIC_BASE_RPC_FALLBACKS = [
  'https://base-rpc.publicnode.com',
  'https://base.publicnode.com',
]

// @deprecated Use getChainConfig(chainId).initialSyncBlock instead.
export const BASE_INITIAL_START_BLOCK = 40_000_000

const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'

// ─── Alchemy asset transfer types ────────────────────────────────────────────

interface AlchemyTransfer {
  blockNum: string
  uniqueId: string
  hash: string
  from: string
  to: string | null
  value: number | null
  erc721TokenId: string | null
  erc1155Metadata: null
  tokenId: null
  asset: string | null
  category: string
  rawContract: {
    value: string | null
    address: string | null
    decimal: string | null
  }
  metadata: { blockTimestamp: string }
}

interface AlchemyAssetTransfersResult {
  transfers: AlchemyTransfer[]
  pageKey?: string
}

// ─── Alchemy fetcher ──────────────────────────────────────────────────────────

async function alchemyGetAssetTransfers(
  url: string,
  params: {
    fromBlock: string
    toAddress?: string
    fromAddress?: string
    category: string[]
    withMetadata: boolean
    excludeZeroValue: boolean
    maxCount: string
    pageKey?: string
  },
): Promise<AlchemyAssetTransfersResult> {
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'alchemy_getAssetTransfers',
    params: [params],
  })
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Alchemy HTTP ${res.status}: ${text.slice(0, 200)}`)
  }
  const json = (await res.json()) as { result?: AlchemyAssetTransfersResult; error?: { code: number; message: string } }
  if (json.error) throw new Error(`Alchemy RPC error ${json.error.code}: ${json.error.message}`)
  if (!json.result) throw new Error('Alchemy returned no result')
  return json.result
}

function alchemyTransferToRaw(t: AlchemyTransfer): RawAssetTransfer {
  return {
    uniqueId: t.uniqueId,
    hash: t.hash,
    blockNum: t.blockNum,
    from: t.from.toLowerCase(),
    to: (t.to ?? '').toLowerCase(),
    value: t.value,
    asset: t.asset,
    rawContract: {
      address: t.rawContract.address?.toLowerCase() ?? null,
      decimal: t.rawContract.decimal ?? null,
      value: t.rawContract.value ?? null,
    },
    metadata: t.metadata ? { blockTimestamp: t.metadata.blockTimestamp } : undefined,
    erc721TokenId: t.erc721TokenId ?? undefined,
  }
}

/**
 * Fetch all ERC-20 asset transfers for a wallet since fromBlock using
 * alchemy_getAssetTransfers (handles DEX swaps / internal transfers).
 * Returns transfers and the highest block number seen.
 */
async function fetchAlchemyTransfers(
  alchemyUrl: string,
  walletAddress: string,
  fromBlockHex: string,
  currentBlock: number,
): Promise<{ transfers: RawAssetTransfer[]; syncedUpToBlock: number }> {
  const category = ['erc20']
  const baseParams = {
    fromBlock: fromBlockHex,
    toBlock: 'latest',
    category,
    withMetadata: true,
    excludeZeroValue: true,
    maxCount: '0x3e8', // 1000 per page
  }

  const allTransfers: RawAssetTransfer[] = []
  let pages = 0

  // Fetch incoming (toAddress = wallet)
  let inPageKey: string | undefined
  do {
    const result = await alchemyGetAssetTransfers(alchemyUrl, {
      ...baseParams,
      toAddress: walletAddress,
      pageKey: inPageKey,
    })
    for (const t of result.transfers) allTransfers.push(alchemyTransferToRaw(t))
    inPageKey = result.pageKey
    pages++
  } while (inPageKey && pages < ALCHEMY_MAX_PAGES)

  // Fetch outgoing (fromAddress = wallet)
  let outPageKey: string | undefined
  do {
    const result = await alchemyGetAssetTransfers(alchemyUrl, {
      ...baseParams,
      fromAddress: walletAddress,
      pageKey: outPageKey,
    })
    for (const t of result.transfers) allTransfers.push(alchemyTransferToRaw(t))
    outPageKey = result.pageKey
    pages++
  } while (outPageKey && pages < ALCHEMY_MAX_PAGES)

  // Dedupe by uniqueId
  const byId = new Map<string, RawAssetTransfer>()
  for (const t of allTransfers) {
    if (!byId.has(t.uniqueId)) byId.set(t.uniqueId, t)
  }

  // Sort by block then uniqueId
  const sorted = Array.from(byId.values()).sort((a, b) => {
    const bd = parseInt(a.blockNum, 16) - parseInt(b.blockNum, 16)
    return bd !== 0 ? bd : a.uniqueId.localeCompare(b.uniqueId)
  })

  // Filter to ERC-20 only (skip NFTs — those are handled separately)
  const erc20Only = sorted.filter((t) => !t.erc721TokenId)

  const maxBlock = erc20Only.reduce((m, t) => {
    const n = parseInt(t.blockNum, 16)
    return n > m ? n : m
  }, currentBlock)

  console.log(`alchemy: ${erc20Only.length} ERC-20 transfers for ${walletAddress.slice(0, 10)} in ${pages} pages, syncedUpTo=${maxBlock}`)
  return { transfers: erc20Only, syncedUpToBlock: maxBlock }
}

// ─── Infura / eth_getLogs path ────────────────────────────────────────────────

function rpcFallbackUrls(env: Env, chainId: number = 8453): string[] {
  const cfg = getChainConfig(chainId)
  const envRecord = env as unknown as Record<string, string | undefined>
  const infuraUrl = cfg.infuraEnvKey ? envRecord[cfg.infuraEnvKey] : undefined
  const publicUrl = cfg.rpcEnvKey ? envRecord[cfg.rpcEnvKey] : undefined
  const urls = [infuraUrl, publicUrl, ...cfg.publicRpcFallbacks].filter((u): u is string => Boolean(u))
  return Array.from(new Set(urls))
}

interface LogResult {
  address: string
  topics: string[]
  data: string
  blockNumber: string
  transactionHash: string
  logIndex: string
}

interface BlockResult {
  number: string
  timestamp: string
}

async function jsonRpcBatch(
  url: string,
  calls: { method: string; params: unknown[] }[],
): Promise<unknown[]> {
  if (calls.length === 0) return []
  const body = calls.map((c, i) => ({ jsonrpc: '2.0', id: i, method: c.method, params: c.params }))
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`RPC HTTP ${res.status}: ${text.slice(0, 200)}`)
  }
  const json = (await res.json()) as { id: number; result?: unknown; error?: { code: number; message: string } }[]
  if (!Array.isArray(json)) throw new Error('RPC response was not an array')
  const byId = new Map(json.map((r) => [r.id, r]))
  return calls.map((_, i) => {
    const r = byId.get(i)
    if (!r) return null
    if (r.error) {
      console.error(`erc20logs[rpc]: call[${i}] ${calls[i].method} error ${r.error.code}: ${r.error.message}`)
      return null
    }
    return r.result ?? null
  })
}

async function fetchLogsInRange(
  url: string,
  fromBlock: number,
  toBlock: number,
  topics: (string | null)[],
  addresses?: string[],
): Promise<LogResult[]> {
  const calls: { method: string; params: unknown[] }[] = []
  for (let start = fromBlock; start <= toBlock; start += BLOCK_CHUNK) {
    const end = Math.min(start + BLOCK_CHUNK - 1, toBlock)
    const filter: Record<string, unknown> = {
      fromBlock: `0x${start.toString(16)}`,
      toBlock: `0x${end.toString(16)}`,
      topics,
    }
    if (addresses && addresses.length > 0) filter.address = addresses
    calls.push({ method: 'eth_getLogs', params: [filter] })
  }
  const logs: LogResult[] = []
  for (let i = 0; i < calls.length; i += LOGS_BATCH_SIZE) {
    const chunk = calls.slice(i, i + LOGS_BATCH_SIZE)
    const results = await jsonRpcBatch(url, chunk)
    for (const r of results) {
      if (Array.isArray(r)) logs.push(...(r as LogResult[]))
    }
  }
  return logs
}

async function fetchBlockTimestamps(url: string, blockNumbers: number[]): Promise<Map<number, number>> {
  const unique = [...new Set(blockNumbers)]
  const map = new Map<number, number>()
  const calls = unique.map((n) => ({ method: 'eth_getBlockByNumber', params: [`0x${n.toString(16)}`, false] }))
  for (let i = 0; i < calls.length; i += BLOCKS_BATCH_SIZE) {
    const chunk = calls.slice(i, i + BLOCKS_BATCH_SIZE)
    const results = await jsonRpcBatch(url, chunk)
    for (let j = 0; j < results.length; j++) {
      const block = results[j] as BlockResult | null
      if (block?.timestamp) map.set(unique[i + j], parseInt(block.timestamp, 16))
    }
  }
  return map
}

function paddedToAddr(topic: string): string {
  return `0x${topic.slice(-40)}`
}

function logToTransfer(log: LogResult, timestamps: Map<number, number>, isNft: boolean): RawAssetTransfer | null {
  if (log.topics.length < 3) return null
  const from = paddedToAddr(log.topics[1])
  const to   = paddedToAddr(log.topics[2])
  const blockNumInt = parseInt(log.blockNumber, 16)
  const blockNum = `0x${blockNumInt.toString(16)}`
  const logIdx = parseInt(log.logIndex ?? '0x0', 16)
  const uniqueId = `${log.transactionHash}:log:${logIdx}`
  const ts = timestamps.get(blockNumInt)
  const isoTs = ts ? new Date(ts * 1000).toISOString() : undefined

  if (isNft) {
    const tokenId = log.topics[3] ? BigInt(log.topics[3]).toString() : undefined
    return {
      uniqueId, hash: log.transactionHash, blockNum, from, to,
      value: null, asset: null,
      rawContract: { address: log.address.toLowerCase(), decimal: null, value: null },
      metadata: isoTs ? { blockTimestamp: isoTs } : undefined,
      erc721TokenId: tokenId,
    }
  }

  const rawValue = log.data && log.data !== '0x' ? log.data.slice(0, 66) : null
  return {
    uniqueId, hash: log.transactionHash, blockNum, from, to,
    value: null, asset: null,
    rawContract: { address: log.address.toLowerCase(), decimal: null, value: rawValue },
    metadata: isoTs ? { blockTimestamp: isoTs } : undefined,
  }
}

async function getCurrentBlock(url: string): Promise<number> {
  let lastError: unknown = null
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const results = await jsonRpcBatch(url, [{ method: 'eth_blockNumber', params: [] }])
      const hex = results[0] as string | null
      if (!hex || typeof hex !== 'string') throw new Error(`eth_blockNumber returned empty from ${url}`)
      const parsed = parseInt(hex, 16)
      if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`eth_blockNumber invalid "${hex}" from ${url}`)
      return parsed
    } catch (error) {
      lastError = error
      console.warn(`erc20logs: eth_blockNumber attempt ${attempt}/3 failed for ${url}:`, error)
    }
  }
  throw new Error(`eth_blockNumber failed after retries: ${String(lastError)}`)
}

async function selectFallbackRpcUrl(env: Env, chainId: number = 8453): Promise<{ url: string; currentBlock: number }> {
  const urls = rpcFallbackUrls(env, chainId)
  if (urls.length === 0) throw new Error(`No fallback RPC URL configured for chain ${chainId}`)
  let lastError: unknown = null
  for (const url of urls) {
    try {
      const currentBlock = await getCurrentBlock(url)
      return { url, currentBlock }
    } catch (error) {
      lastError = error
      console.error(`erc20logs: fallback RPC health check failed for ${url}:`, error)
    }
  }
  throw new Error(`All fallback RPC endpoints failed: ${String(lastError)}`)
}

function isArchiveRangeError(error: unknown): boolean {
  const message = String(error ?? '').toLowerCase()
  return message.includes('archive requests require a personal token') ||
    message.includes('missing trie node') ||
    message.includes('header not found')
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Fetches all ERC-20 transfers for a wallet since fromBlockHex.
 * Uses Alchemy when the chain's Alchemy env var is set (handles DEX swaps correctly),
 * falls back to Infura/public eth_getLogs otherwise.
 *
 * @param chainId  EVM chain ID (default: 8453 — Base).
 */
export async function fetchWalletErc20Transfers(
  env: Env,
  walletAddress: string,
  fromBlockHex: string,
  chainId: number = 8453,
): Promise<{ transfers: RawAssetTransfer[]; syncedUpToBlock: number }> {
  const cfg = getChainConfig(chainId)
  const envRecord = env as unknown as Record<string, string | undefined>
  const alchemyUrl = cfg.alchemyEnvKey ? envRecord[cfg.alchemyEnvKey] : undefined

  // ── Alchemy path ──────────────────────────────────────────────────────────
  if (alchemyUrl) {
    let currentBlock: number
    try {
      const fallback = await selectFallbackRpcUrl(env, chainId)
      currentBlock = fallback.currentBlock
    } catch {
      currentBlock = await getCurrentBlock(alchemyUrl)
    }

    const fromBlock = parseInt(fromBlockHex, 16)
    if (fromBlock > currentBlock) {
      console.log(`alchemy[${chainId}]: wallet ${walletAddress.slice(0, 10)} already at tip (${currentBlock})`)
      return { transfers: [], syncedUpToBlock: currentBlock }
    }

    return fetchAlchemyTransfers(alchemyUrl, walletAddress, fromBlockHex, currentBlock)
  }

  // ── Infura / eth_getLogs fallback path ────────────────────────────────────
  const { url, currentBlock } = await selectFallbackRpcUrl(env, chainId)
  const requestedFromBlock = parseInt(fromBlockHex, 16)
  let fromBlock = requestedFromBlock

  if (fromBlock > currentBlock) {
    console.log(`erc20logs: wallet ${walletAddress.slice(0, 10)} already at current block ${currentBlock}`)
    return { transfers: [], syncedUpToBlock: currentBlock }
  }

  const paddedAddr = `0x${walletAddress.replace(/^0x/i, '').toLowerCase().padStart(64, '0')}`
  let toBlock = Math.min(fromBlock + MAX_BLOCKS_PER_RUN - 1, currentBlock)
  let incoming: LogResult[] = []
  let outgoing: LogResult[] = []

  const runLogScan = async (start: number, end: number) => {
    console.log(`erc20logs: scanning ${walletAddress.slice(0, 10)} blocks ${start}–${end} (${end - start + 1} blocks)`)
    const [inLogs, outLogs] = await Promise.all([
      fetchLogsInRange(url, start, end, [TRANSFER_TOPIC, null, paddedAddr]),
      fetchLogsInRange(url, start, end, [TRANSFER_TOPIC, paddedAddr]),
    ])
    incoming = inLogs
    outgoing = outLogs
  }

  try {
    await runLogScan(fromBlock, toBlock)
  } catch (error) {
    if (!isArchiveRangeError(error)) throw error
    const recentStart = Math.max(currentBlock - MAX_BLOCKS_PER_RUN + 1, 0)
    if (recentStart <= fromBlock) throw error
    console.warn(`erc20logs: archive denied for ${walletAddress.slice(0, 10)}; retrying recent window`)
    fromBlock = recentStart
    toBlock = currentBlock
    try {
      await runLogScan(fromBlock, toBlock)
    } catch (retryError) {
      if (!isArchiveRangeError(retryError)) throw retryError
      console.warn(`erc20logs: still denied for ${walletAddress.slice(0, 10)}; returning empty`)
      return { transfers: [], syncedUpToBlock: currentBlock }
    }
  }

  console.log(`erc20logs: got ${incoming.length} incoming + ${outgoing.length} outgoing for ${walletAddress.slice(0, 10)}`)

  const byId = new Map<string, LogResult>()
  for (const log of [...incoming, ...outgoing]) {
    const key = `${log.transactionHash}:log:${parseInt(log.logIndex ?? '0x0', 16)}`
    if (!byId.has(key)) byId.set(key, log)
  }

  const allLogs = Array.from(byId.values()).sort((a, b) => {
    const bd = parseInt(a.blockNumber, 16) - parseInt(b.blockNumber, 16)
    if (bd !== 0) return bd
    return parseInt(a.logIndex, 16) - parseInt(b.logIndex, 16)
  })

  const erc20Logs = allLogs.filter((l) => l.topics.length === 3)
  const uniqueBlocks = [...new Set(erc20Logs.map((l) => parseInt(l.blockNumber, 16)))]
  let timestamps = new Map<number, number>()
  try {
    timestamps = await fetchBlockTimestamps(url, uniqueBlocks)
  } catch (error) {
    if (!isArchiveRangeError(error)) throw error
    console.warn(`erc20logs: timestamp lookup denied for ${walletAddress.slice(0, 10)}; continuing without timestamps`)
  }

  const transfers = erc20Logs
    .map((l) => logToTransfer(l, timestamps, false))
    .filter((t): t is RawAssetTransfer => t !== null)

  console.log(`erc20logs: ${transfers.length} ERC-20 transfers for ${walletAddress.slice(0, 10)}, syncedUpTo=${toBlock}`)
  return { transfers, syncedUpToBlock: toBlock }
}

/**
 * Fetches all ERC-721 transfers for a wallet scoped to specific contract
 * addresses (LP position managers).
 *
 * Primary path: Alchemy alchemy_getAssetTransfers with category=['erc721'],
 * filtered to the given contracts. Covers the full chain history with
 * pagination and no block-range limit.
 *
 * Fallback: eth_getLogs chunked across MAX_BLOCKS_PER_RUN windows.
 *
 * @param chainId  EVM chain ID (default: 8453 — Base).
 */
export async function fetchWalletNftTransfersForContracts(
  env: Env,
  walletAddress: string,
  contractAddresses: string[],
  _fromBlockHex: string,
  chainId: number = 8453,
): Promise<RawAssetTransfer[]> {
  if (contractAddresses.length === 0) return []
  const lowerContracts = new Set(contractAddresses.map((a) => a.toLowerCase()))
  const cfg = getChainConfig(chainId)
  const envRecord = env as unknown as Record<string, string | undefined>
  const alchemyUrl = cfg.alchemyEnvKey ? envRecord[cfg.alchemyEnvKey] : undefined

  // ── Alchemy path (preferred — covers full history via pagination) ──────────
  if (alchemyUrl) {
    const url = alchemyUrl
    const allTransfers: RawAssetTransfer[] = []
    const baseParams = {
      fromBlock: '0x0',
      toBlock: 'latest',
      category: ['erc721'],
      withMetadata: true,
      excludeZeroValue: false,
      maxCount: '0x3e8',
    }
    let pages = 0

    for (const direction of ['toAddress', 'fromAddress'] as const) {
      let pageKey: string | undefined
      do {
        const result = await alchemyGetAssetTransfers(url, {
          ...baseParams,
          [direction]: walletAddress,
          pageKey,
        })
        for (const t of result.transfers) {
          const raw = alchemyTransferToRaw(t)
          if (raw.rawContract.address && lowerContracts.has(raw.rawContract.address.toLowerCase())) {
            allTransfers.push(raw)
          }
        }
        pageKey = result.pageKey
        pages++
      } while (pageKey && pages < ALCHEMY_MAX_PAGES * 2)
    }

    const byId = new Map<string, RawAssetTransfer>()
    for (const t of allTransfers) byId.set(t.uniqueId, t)

    console.log(`erc20logs[nft/alchemy]: ${byId.size} NFT transfers for ${walletAddress.slice(0, 10)} in ${pages} pages`)
    return Array.from(byId.values()).sort((a, b) => parseInt(a.blockNum, 16) - parseInt(b.blockNum, 16))
  }

  // ── eth_getLogs fallback — scan up to 20 windows across chain history ───────
  const { url, currentBlock } = await selectFallbackRpcUrl(env, chainId)
  const paddedAddr = `0x${walletAddress.replace(/^0x/i, '').toLowerCase().padStart(64, '0')}`
  const contractList = Array.from(lowerContracts)
  const allLogs: LogResult[] = []
  const WINDOW = MAX_BLOCKS_PER_RUN
  const MAX_WINDOWS = 20

  for (let w = 0; w < MAX_WINDOWS; w++) {
    const start = w * WINDOW
    const end = Math.min(start + WINDOW - 1, currentBlock)
    if (start > currentBlock) break
    try {
      const [inLogs, outLogs] = await Promise.all([
        fetchLogsInRange(url, start, end, [TRANSFER_TOPIC, null, paddedAddr], contractList),
        fetchLogsInRange(url, start, end, [TRANSFER_TOPIC, paddedAddr], contractList),
      ])
      for (const l of [...inLogs, ...outLogs]) {
        const key = `${l.transactionHash}:log:${parseInt(l.logIndex ?? '0x0', 16)}`
        if (!allLogs.some(x => `${x.transactionHash}:log:${parseInt(x.logIndex ?? '0x0', 16)}` === key)) {
          allLogs.push(l)
        }
      }
    } catch (err) {
      console.warn(`erc20logs[nft/logs]: window ${start}-${end} failed:`, err)
    }
  }

  const nftLogs = allLogs.filter((l) => l.topics.length === 4).sort((a, b) => {
    const bd = parseInt(a.blockNumber, 16) - parseInt(b.blockNumber, 16)
    return bd !== 0 ? bd : parseInt(a.logIndex, 16) - parseInt(b.logIndex, 16)
  })

  const uniqueBlocks = [...new Set(nftLogs.map((l) => parseInt(l.blockNumber, 16)))]
  let timestamps = new Map<number, number>()
  try {
    timestamps = await fetchBlockTimestamps(url, uniqueBlocks)
  } catch { /* timestamps are optional */ }

  return nftLogs
    .map((l) => logToTransfer(l, timestamps, true))
    .filter((t): t is RawAssetTransfer => t !== null)
}
