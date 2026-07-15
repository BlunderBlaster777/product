import { describe, expect, it } from 'vitest'
import { getAmountsForLiquidity, getSqrtRatioAtTick } from './uniswapV3Math'

const Q96 = 1n << 96n

function approxEqual(a: bigint, b: bigint, maxRelativeErrorPct = 0.0001): boolean {
  const diff = a > b ? a - b : b - a
  const allowed = (b > 0n ? b : 1n) * BigInt(Math.round(maxRelativeErrorPct * 1_000_000)) / 100_000_000n
  return diff <= (allowed > 0n ? allowed : 1n)
}

describe('getSqrtRatioAtTick', () => {
  it('tick 0 is exactly Q96 (price 1.0)', () => {
    expect(getSqrtRatioAtTick(0)).toBe(Q96)
  })

  it('is strictly increasing with tick', () => {
    const a = getSqrtRatioAtTick(-1000)
    const b = getSqrtRatioAtTick(0)
    const c = getSqrtRatioAtTick(1000)
    expect(a).toBeLessThan(b)
    expect(b).toBeLessThan(c)
  })

  it('sqrtRatio(tick) * sqrtRatio(-tick) ~= Q96^2 (price(t) * price(-t) = 1)', () => {
    for (const tick of [60, 600, 6000, 60000]) {
      const up = getSqrtRatioAtTick(tick)
      const down = getSqrtRatioAtTick(-tick)
      expect(approxEqual(up * down, Q96 * Q96)).toBe(true)
    }
  })

  it('rejects out-of-range ticks', () => {
    expect(() => getSqrtRatioAtTick(887273)).toThrow()
    expect(() => getSqrtRatioAtTick(-887273)).toThrow()
  })
})

describe('getAmountsForLiquidity', () => {
  const lower = getSqrtRatioAtTick(-1000)
  const upper = getSqrtRatioAtTick(1000)

  it('price below range -> all token0, zero token1', () => {
    const belowRange = getSqrtRatioAtTick(-2000)
    const { amount0, amount1 } = getAmountsForLiquidity(belowRange, lower, upper, 1_000_000n)
    expect(amount0).toBeGreaterThan(0n)
    expect(amount1).toBe(0n)
  })

  it('price above range -> all token1, zero token0', () => {
    const aboveRange = getSqrtRatioAtTick(2000)
    const { amount0, amount1 } = getAmountsForLiquidity(aboveRange, lower, upper, 1_000_000n)
    expect(amount0).toBe(0n)
    expect(amount1).toBeGreaterThan(0n)
  })

  it('price inside range -> both amounts positive', () => {
    const inRange = getSqrtRatioAtTick(0)
    const { amount0, amount1 } = getAmountsForLiquidity(inRange, lower, upper, 1_000_000n)
    expect(amount0).toBeGreaterThan(0n)
    expect(amount1).toBeGreaterThan(0n)
  })

  it('is linear in liquidity (2x liquidity -> ~2x amounts)', () => {
    const inRange = getSqrtRatioAtTick(0)
    const single = getAmountsForLiquidity(inRange, lower, upper, 1_000_000n)
    const doubled = getAmountsForLiquidity(inRange, lower, upper, 2_000_000n)
    expect(approxEqual(doubled.amount0, single.amount0 * 2n)).toBe(true)
    expect(approxEqual(doubled.amount1, single.amount1 * 2n)).toBe(true)
  })

  it('is symmetric in tick range at the midpoint price (equal token0/token1 value when range is centered)', () => {
    const inRange = getSqrtRatioAtTick(0)
    const { amount0, amount1 } = getAmountsForLiquidity(inRange, lower, upper, 1_000_000n)
    // At the exact center of a symmetric range, amount0 and amount1 should be
    // within a small tolerance of each other (both denominated in raw token units
    // at price ~1, since tick 0 => price0in1 = 1).
    expect(approxEqual(amount0, amount1, 1)).toBe(true)
  })
})
