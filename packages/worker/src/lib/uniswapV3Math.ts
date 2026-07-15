/**
 * Pure bigint Q64.96 fixed-point math for Uniswap V3-style concentrated
 * liquidity (also used by Uniswap V3 forks like Aerodrome Slipstream).
 * Ported from Uniswap's TickMath.sol / LiquidityAmounts.sol. No floats —
 * precision loss here would silently skew every CL position's valuation.
 */

const Q96 = 1n << 96n
const MIN_TICK = -887272
const MAX_TICK = 887272

/** floor(sqrt(n)) for a non-negative bigint, via Newton's method. */
function sqrtBigInt(value: bigint): bigint {
  if (value < 0n) throw new RangeError('sqrtBigInt of negative value')
  if (value < 2n) return value
  let x0 = value
  let x1 = (x0 + 1n) >> 1n
  while (x1 < x0) {
    x0 = x1
    x1 = (x0 + value / x0) >> 1n
  }
  return x0
}

/**
 * tick -> sqrtPriceX96, i.e. sqrt(1.0001^tick) * 2^96, as an integer.
 * Reference port of TickMath.getSqrtRatioAtTick — same result type/shape
 * as the Solidity original, just computed via a high-precision bigint
 * sqrt instead of the bit-shifted magic-constant approximation (the
 * approximation exists on-chain for gas; we have no gas budget to save).
 */
export function getSqrtRatioAtTick(tick: number): bigint {
  if (!Number.isInteger(tick) || tick < MIN_TICK || tick > MAX_TICK) {
    throw new RangeError(`tick out of range: ${tick}`)
  }
  // sqrt(1.0001^tick) * 2^96 = sqrt(1.0001^tick * 2^192)
  // Compute 1.0001^tick at high precision using a scaled bigint base, then take an integer sqrt.
  const PRECISION = 1n << 200n // generous headroom above 2^192 to keep sqrt error sub-wei
  const base = 10001n // 1.0001 as base/10000
  const denom = 10000n

  // 1.0001^tick via exponentiation by squaring on the rational base/denom,
  // scaled by PRECISION. Negative ticks just swap base/denom (1.0001^-n = (10000/10001)^n).
  let num = PRECISION
  let den = 1n
  let b = tick >= 0 ? base : denom
  let d = tick >= 0 ? denom : base
  let e = Math.abs(tick)
  while (e > 0) {
    if (e & 1) {
      num *= b
      den *= d
    }
    b *= b
    d *= d
    e >>= 1
  }
  const ratio = num / den // 1.0001^tick scaled by PRECISION

  // sqrtPriceX96 = sqrt(ratio / PRECISION) * 2^96 = sqrt(ratio * 2^192 / PRECISION)
  const scaled = (ratio << 192n) / PRECISION
  return sqrtBigInt(scaled)
}

/**
 * Given the pool's current sqrtPriceX96 and a position's tick range, return
 * the (token0, token1) amounts represented by `liquidity`. Port of
 * LiquidityAmounts.getAmountsForLiquidity — handles all three cases: price
 * below range (all token0), above range (all token1), or inside range (both).
 */
export function getAmountsForLiquidity(
  sqrtPriceX96: bigint,
  sqrtRatioLowerX96: bigint,
  sqrtRatioUpperX96: bigint,
  liquidity: bigint,
): { amount0: bigint; amount1: bigint } {
  if (sqrtRatioLowerX96 > sqrtRatioUpperX96) {
    ;[sqrtRatioLowerX96, sqrtRatioUpperX96] = [sqrtRatioUpperX96, sqrtRatioLowerX96]
  }

  if (sqrtPriceX96 <= sqrtRatioLowerX96) {
    return { amount0: getAmount0ForLiquidity(sqrtRatioLowerX96, sqrtRatioUpperX96, liquidity), amount1: 0n }
  }
  if (sqrtPriceX96 >= sqrtRatioUpperX96) {
    return { amount0: 0n, amount1: getAmount1ForLiquidity(sqrtRatioLowerX96, sqrtRatioUpperX96, liquidity) }
  }
  return {
    amount0: getAmount0ForLiquidity(sqrtPriceX96, sqrtRatioUpperX96, liquidity),
    amount1: getAmount1ForLiquidity(sqrtRatioLowerX96, sqrtPriceX96, liquidity),
  }
}

function getAmount0ForLiquidity(sqrtRatioAX96: bigint, sqrtRatioBX96: bigint, liquidity: bigint): bigint {
  if (sqrtRatioAX96 > sqrtRatioBX96) [sqrtRatioAX96, sqrtRatioBX96] = [sqrtRatioBX96, sqrtRatioAX96]
  if (sqrtRatioAX96 === 0n) throw new RangeError('sqrtRatioAX96 must be > 0')
  return (liquidity * Q96 * (sqrtRatioBX96 - sqrtRatioAX96)) / sqrtRatioBX96 / sqrtRatioAX96
}

function getAmount1ForLiquidity(sqrtRatioAX96: bigint, sqrtRatioBX96: bigint, liquidity: bigint): bigint {
  if (sqrtRatioAX96 > sqrtRatioBX96) [sqrtRatioAX96, sqrtRatioBX96] = [sqrtRatioBX96, sqrtRatioAX96]
  return (liquidity * (sqrtRatioBX96 - sqrtRatioAX96)) / Q96
}
