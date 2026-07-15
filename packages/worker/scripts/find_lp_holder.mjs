import { createPublicClient, http, parseAbiItem } from 'viem'
import { base } from 'viem/chains'

const pair = (process.argv[2] || '').trim()

if (!/^0x[a-fA-F0-9]{40}$/.test(pair)) {
  console.error('Usage: node find_lp_holder.mjs <lp_token_address>')
  process.exit(1)
}

const client = createPublicClient({
  chain: base,
  transport: http('https://mainnet.base.org'),
})

const transferEvent = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)')
const erc20Abi = [
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'owner', type: 'address' }],
    outputs: [{ type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'decimals',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint8' }],
  },
]

const latest = await client.getBlockNumber()
const chunkSize = 8_000n
const minBlock = latest > 300_000n ? latest - 300_000n : 0n
const holders = []
const seen = new Set()
const decimals = Number(await client.readContract({ address: pair, abi: erc20Abi, functionName: 'decimals' }))

for (let toBlock = latest; toBlock > minBlock && holders.length < 5; toBlock -= chunkSize) {
  const fromBlock = toBlock > chunkSize ? toBlock - chunkSize + 1n : 0n
  const logs = await client.getLogs({
    address: pair,
    event: transferEvent,
    fromBlock,
    toBlock,
  })

  for (let index = logs.length - 1; index >= 0 && holders.length < 5; index -= 1) {
    const log = logs[index]
    const to = log.args.to
    if (!to) continue
    const normalized = to.toLowerCase()
    if (normalized === pair.toLowerCase() || normalized === '0x0000000000000000000000000000000000000000') continue
    if (seen.has(normalized)) continue
    seen.add(normalized)

    const balance = await client.readContract({
      address: pair,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [to],
    })
    const humanBalance = Number(balance) / 10 ** decimals
    if (humanBalance <= 0) continue

    holders.push({
      wallet: to,
      balance: humanBalance,
      block: Number(log.blockNumber),
      tx: log.transactionHash,
    })
    console.error(`holder ${to} ${humanBalance}`)
  }
}

console.log(JSON.stringify(holders, null, 2))