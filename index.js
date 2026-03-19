import express from 'express'
import cors from 'cors'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'

const {
  CDP_API_KEY_NAME,
  CDP_API_KEY_PRIVATE_KEY,
  CDP_WALLET_DATA,
  NETWORK_ID = 'base-mainnet',
  PORT = 3000,
  MCP_SECRET,
} = process.env

if (!CDP_API_KEY_NAME || !CDP_API_KEY_PRIVATE_KEY) {
  console.error('Missing CDP_API_KEY_NAME or CDP_API_KEY_PRIVATE_KEY')
  process.exit(1)
}

let agentkit
let walletProvider

async function initAgentkit() {
  const {
    AgentKit,
    CdpWalletProvider,
    cdpApiActionProvider,
    cdpWalletActionProvider,
    walletActionProvider,
  } = await import('@coinbase/agentkit')

  const walletConfig = {
    apiKeyName: CDP_API_KEY_NAME,
    apiKeyPrivateKey: CDP_API_KEY_PRIVATE_KEY.replace(/\\n/g, '\n'),
    networkId: NETWORK_ID,
  }
  if (CDP_WALLET_DATA) walletConfig.cdpWalletData = CDP_WALLET_DATA

  walletProvider = await CdpWalletProvider.configureWithWallet(walletConfig)

  agentkit = await AgentKit.from({
    walletProvider,
    actionProviders: [
      cdpApiActionProvider({
        apiKeyName: CDP_API_KEY_NAME,
        apiKeyPrivateKey: CDP_API_KEY_PRIVATE_KEY.replace(/\\n/g, '\n'),
      }),
      cdpWalletActionProvider(),
      walletActionProvider(),
    ],
  })

  const address = await walletProvider.getAddress()
  console.log(`AgentKit ready | network: ${NETWORK_ID} | address: ${address}`)
}

const TOOLS = [
  {
    name: 'get_wallet_address',
    description: 'Get the MPC wallet address and network',
    inputSchema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'get_wallet_balance',
    description: 'Get token balance of the MPC wallet. assetId: "eth", "usdc", etc.',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', default: 'eth' },
      },
      required: [],
    },
  },
  {
    name: 'transfer_asset',
    description: 'Transfer ETH or ERC-20 tokens to an address',
    inputSchema: {
      type: 'object',
      properties: {
        to:      { type: 'string', description: 'Recipient address' },
        amount:  { type: 'string', description: 'Amount e.g. "0.01"' },
        assetId: { type: 'string', default: 'eth' },
        gasless: { type: 'boolean', default: false },
      },
      required: ['to', 'amount'],
    },
  },
  {
    name: 'deploy_token',
    description: 'Deploy an ERC-20 token',
    inputSchema: {
      type: 'object',
      properties: {
        name:        { type: 'string' },
        symbol:      { type: 'string' },
        totalSupply: { type: 'string', description: 'e.g. "1000000"' },
      },
      required: ['name', 'symbol', 'totalSupply'],
    },
  },
  {
    name: 'deploy_nft',
    description: 'Deploy an ERC-721 NFT contract',
    inputSchema: {
      type: 'object',
      properties: {
        name:    { type: 'string' },
        symbol:  { type: 'string' },
        baseURI: { type: 'string' },
      },
      required: ['name', 'symbol', 'baseURI'],
    },
  },
  {
    name: 'request_faucet',
    description: 'Request testnet tokens (testnets only)',
    inputSchema: {
      type: 'object',
      properties: {
        assetId: { type: 'string', default: 'eth' },
      },
      required: [],
    },
  },
  {
    name: 'wrap_eth',
    description: 'Wrap ETH to WETH',
    inputSchema: {
      type: 'object',
      properties: {
        amount: { type: 'string' },
      },
      required: ['amount'],
    },
  },
  {
    name: 'get_wallet_info',
    description: 'Get wallet address + exportable backup data for CDP_WALLET_DATA env var',
    inputSchema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'list_actions',
    description: 'List all available AgentKit actions on this server',
    inputSchema: { type: 'object', properties: {}, required: [] },
  },
]

async function callTool(name, args) {
  if (!agentkit || !walletProvider) throw new Error('AgentKit not ready')

  const getAction = (actionName) => {
    const all = agentkit.getActions()
    const a = all.find(x => x.name === actionName)
    if (!a) throw new Error(`Action "${actionName}" not found. Available: ${all.map(x => x.name).join(', ')}`)
    return a
  }

  switch (name) {
    case 'get_wallet_address': {
      const address = await walletProvider.getAddress()
      return { address, network: NETWORK_ID }
    }
    case 'get_wallet_balance': {
      const a = getAction('get_balance')
      const result = await a.invoke({ assetId: args.assetId || 'eth' })
      return { result }
    }
    case 'transfer_asset': {
      const a = getAction('transfer')
      const result = await a.invoke({
        amount: args.amount,
        assetId: args.assetId || 'eth',
        destination: args.to,
        gasless: args.gasless || false,
      })
      return { result }
    }
    case 'deploy_token': {
      const result = await getAction('deploy_token').invoke(args)
      return { result }
    }
    case 'deploy_nft': {
      const result = await getAction('deploy_nft').invoke(args)
      return { result }
    }
    case 'request_faucet': {
      const result = await getAction('request_faucet_funds').invoke({ assetId: args.assetId || 'eth' })
      return { result }
    }
    case 'wrap_eth': {
      const result = await getAction('wrap_eth').invoke({ amount: args.amount })
      return { result }
    }
    case 'get_wallet_info': {
      const address = await walletProvider.getAddress()
      const walletData = await walletProvider.exportWallet()
      return {
        address,
        network: NETWORK_ID,
        walletDataBackup: JSON.stringify(walletData),
      }
    }
    case 'list_actions': {
      return { actions: agentkit.getActions().map(a => ({ name: a.name, description: a.description })) }
    }
    default:
      throw new Error(`Unknown tool: ${name}`)
  }
}

function createMcpServer() {
  const server = new Server(
    { name: 'cdp-wallet-mcp', version: '1.0.0' },
    { capabilities: { tools: {} } }
  )
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }))
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params
    try {
      const result = await callTool(name, args || {})
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] }
    } catch (err) {
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true }
    }
  })
  return server
}

const app = express()
app.use(cors())
app.use(express.json())

const auth = (req, res, next) => {
  if (!MCP_SECRET) return next()
  if (req.headers.authorization !== `Bearer ${MCP_SECRET}`) return res.status(401).json({ error: 'unauthorized' })
  next()
}

app.get('/', (_, res) => res.json({
  name: 'cdp-wallet-mcp',
  network: NETWORK_ID,
  status: agentkit ? 'ready' : 'initializing',
  tools: TOOLS.map(t => t.name),
  sse: '/sse',
}))

const transports = new Map()

app.get('/sse', auth, async (req, res) => {
  const transport = new SSEServerTransport('/messages', res)
  const server = createMcpServer()
  transports.set(transport.sessionId, transport)
  res.on('close', () => transports.delete(transport.sessionId))
  await server.connect(transport)
})

app.post('/messages', auth, async (req, res) => {
  const transport = transports.get(req.query.sessionId)
  if (!transport) return res.status(404).json({ error: 'session not found' })
  await transport.handlePostMessage(req, res)
})

async function main() {
  await initAgentkit()
  app.listen(PORT, () => {
    console.log(`CDP MCP Server :${PORT} [${NETWORK_ID}]`)
    console.log(`SSE → /sse  |  Health → /`)
  })
}

main().catch(err => { console.error('Fatal:', err); process.exit(1) })
