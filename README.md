# CDP MCP Server // n0b0dy

MCP server exposing Coinbase CDP wallet operations via SSE transport.
Deploys to Railway. Works with Claude, Cursor, or any MCP client.

## Tools

| Tool | Description |
|------|-------------|
| `get_wallet_address` | Get MPC wallet address |
| `get_wallet_balance` | Check native token balance |
| `transfer_asset` | Send ETH or ERC-20 tokens |
| `deploy_token` | Deploy ERC-20 contract |
| `deploy_nft` | Deploy ERC-721 contract |
| `request_faucet` | Get testnet tokens |
| `wrap_eth` | Wrap ETH → WETH |
| `get_network_info` | Network info + wallet backup data |

## Setup

### 1. Get CDP API credentials
- Go to portal.cdp.coinbase.com → API Keys → Create API Key
- Download the JSON file — contains `name` and `privateKey`

### 2. Deploy to Railway
1. Push this repo to GitHub
2. New Railway project → Deploy from GitHub
3. Add environment variables (see `.env.example`)
4. Deploy

### 3. Connect to Claude
Add to your MCP client config:
```json
{
  "mcpServers": {
    "cdp-wallet": {
      "url": "https://your-railway-url.railway.app/sse",
      "headers": {
        "Authorization": "Bearer YOUR_MCP_SECRET"
      }
    }
  }
}
```

## Wallet Persistence
On first run, a new MPC wallet is created. Call `get_network_info` to get
the `walletDataBackup` value, then set it as `CDP_WALLET_DATA` env var in
Railway so the same wallet is reused across restarts.
