import { formatUnits } from 'viem'
import { getPublicClient } from '../lib/client'
import type { Env, Position } from '../types'

// Aave v3 Pool contract on Base
const AAVE_POOL_ADDRESS = '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5' as const

const AAVE_POOL_ABI = [
  {
    name: 'getUserAccountData',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'user', type: 'address' }],
    outputs: [
      { name: 'totalCollateralBase', type: 'uint256' },
      { name: 'totalDebtBase', type: 'uint256' },
      { name: 'availableBorrowsBase', type: 'uint256' },
      { name: 'currentLiquidationThreshold', type: 'uint256' },
      { name: 'ltv', type: 'uint256' },
      { name: 'healthFactor', type: 'uint256' },
    ],
  },
] as const

// Aave returns healthFactor = type(uint256).max for accounts with no debt.
// Clamp anything absurdly large to a sentinel so downstream math/JSON is sane.
const NO_DEBT_HF = 999

/**
 * Read a wallet's aggregate Aave v3 position on Base.
 * Base-currency amounts (collateral/debt) are reported with 8 decimals;
 * healthFactor with 18.
 */
export async function getAavePosition(
  walletAddress: `0x${string}`,
  env: Env,
): Promise<Position> {
  const client = getPublicClient(env)
  const data = await client.readContract({
    address: AAVE_POOL_ADDRESS,
    abi: AAVE_POOL_ABI,
    functionName: 'getUserAccountData',
    args: [walletAddress],
  })

  const totalCollateralUsd = parseFloat(formatUnits(data[0], 8))
  const totalDebtUsd = parseFloat(formatUnits(data[1], 8))
  const rawHf = parseFloat(formatUnits(data[5], 18))
  const healthFactor = !Number.isFinite(rawHf) || rawHf > NO_DEBT_HF ? NO_DEBT_HF : rawHf

  return {
    protocol: 'aave',
    healthFactor,
    collateralUsd: totalCollateralUsd,
    debtUsd: totalDebtUsd,
    // Only meaningful once there is debt to be liquidated against.
    hasPosition: totalDebtUsd > 0,
  }
}
