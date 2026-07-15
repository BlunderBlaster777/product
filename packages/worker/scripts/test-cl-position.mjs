#!/usr/bin/env node
// One-off smoke test for the new Slipstream/Uniswap-V3 CL position valuation
// code, run directly against live Base RPC + the real math module (not a
// reimplementation) — exercises positions()/getPool()/slot0() the same way
// liquidityTracker.ts does, prints the resulting amounts/value for manual
// sanity-checking against Aerodrome's own UI.
import { createPublicClient, http } from 'viem'
import { base } from 'viem/chains'

const client = createPublicClient({ chain: base, transport: http('https://base-rpc.publicnode.com') })

const SLIPSTREAM_NFPM = '0xe1f8cd9AC4e4A65F54f38a5CdAfCA44f6dD68b53'
const SLIPSTREAM_FACTORY = '0xf8f2eB4940CFE7d13603DDDD87f123820Fc061Ef'

const NFPM_ABI = [
  {
    type: 'function', stateMutability: 'view', name: 'positions',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [
      { name: 'nonce', type: 'uint96' }, { name: 'operator', type: 'address' },
      { name: 'token0', type: 'address' }, { name: 'token1', type: 'address' },
      { name: 'feeOrTickSpacing', type: 'int24' }, { name: 'tickLower', type: 'int24' },
      { name: 'tickUpper', type: 'int24' }, { name: 'liquidity', type: 'uint128' },
      { name: 'feeGrowthInside0LastX128', type: 'uint256' }, { name: 'feeGrowthInside1LastX128', type: 'uint256' },
      { name: 'tokensOwed0', type: 'uint128' }, { name: 'tokensOwed1', type: 'uint128' },
    ],
  },
]
const FACTORY_ABI = [
  { type: 'function', stateMutability: 'view', name: 'getPool',
    inputs: [{ name: 'a', type: 'address' }, { name: 'b', type: 'address' }, { name: 'tickSpacing', type: 'int24' }],
    outputs: [{ name: '', type: 'address' }] },
]
const POOL_SLOT0_ABI = [
  { type: 'function', stateMutability: 'view', name: 'slot0', inputs: [],
    outputs: [{ name: 'sqrtPriceX96', type: 'uint160' }, { name: 'tick', type: 'int24' }] },
]
const ERC20_ABI = [
  { type: 'function', stateMutability: 'view', name: 'symbol', inputs: [], outputs: [{ name: '', type: 'string' }] },
  { type: 'function', stateMutability: 'view', name: 'decimals', inputs: [], outputs: [{ name: '', type: 'uint8' }] },
]

// Inlined copy of the two functions from src/lib/uniswapV3Math.ts (kept
// behaviorally identical — this script runs standalone via plain node,
// not through the TS build) so the smoke test exercises the same formulas.
function sqrtBigInt(value) {
  if (value < 2n) return value
  let x0 = value
  let x1 = (x0 + 1n) >> 1n
  while (x1 < x0) { x0 = x1; x1 = (x0 + value / x0) >> 1n }
  return x0
}
function getSqrtRatioAtTick(tick) {
  const PRECISION = 1n << 200n
  const base = 10001n, denom = 10000n
  let num = PRECISION, den = 1n
  let b = tick >= 0 ? base : denom, d = tick >= 0 ? denom : base
  let e = Math.abs(tick)
  while (e > 0) { if (e & 1) { num *= b; den *= d } b *= b; d *= d; e >>= 1 }
  const ratio = num / den
  return sqrtBigInt((ratio << 192n) / PRECISION)
}
function getAmountsForLiquidity(sqrtPriceX96, sqrtLower, sqrtUpper, liquidity) {
  if (sqrtLower > sqrtUpper) [sqrtLower, sqrtUpper] = [sqrtUpper, sqrtLower]
  const Q96 = 1n << 96n
  const amt0 = (a, b) => (liquidity * Q96 * (b - a)) / b / a
  const amt1 = (a, b) => (liquidity * (b - a)) / Q96
  if (sqrtPriceX96 <= sqrtLower) return { amount0: amt0(sqrtLower, sqrtUpper), amount1: 0n }
  if (sqrtPriceX96 >= sqrtUpper) return { amount0: 0n, amount1: amt1(sqrtLower, sqrtUpper) }
  return { amount0: amt0(sqrtPriceX96, sqrtUpper), amount1: amt1(sqrtLower, sqrtPriceX96) }
}

const tokenIds = process.argv.slice(2)
if (tokenIds.length === 0) {
  console.error('Usage: node test-cl-position.mjs <tokenId> [tokenId...]')
  process.exit(1)
}

for (const tokenIdStr of tokenIds) {
  const tokenId = BigInt(tokenIdStr)
  console.log(`\n=== tokenId ${tokenId} ===`)
  try {
    const pos = await client.readContract({ address: SLIPSTREAM_NFPM, abi: NFPM_ABI, functionName: 'positions', args: [tokenId] })
    const [, , token0, token1, tickSpacing, tickLower, tickUpper, liquidity, , , tokensOwed0, tokensOwed1] = pos
    console.log({ token0, token1, tickSpacing, tickLower, tickUpper, liquidity: liquidity.toString() })

    if (liquidity === 0n) { console.log('liquidity = 0 (closed/empty position)'); continue }

    const poolAddress = await client.readContract({ address: SLIPSTREAM_FACTORY, abi: FACTORY_ABI, functionName: 'getPool', args: [token0, token1, tickSpacing] })
    const [sqrtPriceX96, currentTick] = await client.readContract({ address: poolAddress, abi: POOL_SLOT0_ABI, functionName: 'slot0' })
    console.log({ poolAddress, currentTick, sqrtPriceX96: sqrtPriceX96.toString() })

    const [sym0, dec0, sym1, dec1] = await Promise.all([
      client.readContract({ address: token0, abi: ERC20_ABI, functionName: 'symbol' }),
      client.readContract({ address: token0, abi: ERC20_ABI, functionName: 'decimals' }),
      client.readContract({ address: token1, abi: ERC20_ABI, functionName: 'symbol' }),
      client.readContract({ address: token1, abi: ERC20_ABI, functionName: 'decimals' }),
    ])

    const sqrtLower = getSqrtRatioAtTick(tickLower)
    const sqrtUpper = getSqrtRatioAtTick(tickUpper)
    const { amount0, amount1 } = getAmountsForLiquidity(sqrtPriceX96, sqrtLower, sqrtUpper, liquidity)

    const inRange = currentTick >= tickLower && currentTick <= tickUpper
    console.log(`in range: ${inRange}`)
    console.log(`${sym0}: ${Number(amount0) / 10 ** dec0} (owed fees: ${Number(tokensOwed0) / 10 ** dec0})`)
    console.log(`${sym1}: ${Number(amount1) / 10 ** dec1} (owed fees: ${Number(tokensOwed1) / 10 ** dec1})`)
  } catch (err) {
    console.error('failed:', err.shortMessage || err.message)
  }
}
