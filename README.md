# Crypto Payment Gateway Lite (Pilot)

A minimal **self-hosted USDT/USDC payment gateway** with non-custodial on-chain settlement and **HMAC-signed webhooks** — no third-party processor fees or custody.

Built on **Hardhat 3**, **OpenZeppelin Contracts 5**, **viem**, and **Node.js 22+**. Use it to learn, prototype, or validate a self-hosted stablecoin checkout flow. When you're ready to launch, [Blockchain App Factory](https://www.blockchainappfactory.com/) builds the production version.

[![CI](https://github.com/blockchainappfactory/crypto-payment-gateway-lite/actions/workflows/ci.yml/badge.svg)](https://github.com/blockchainappfactory/crypto-payment-gateway-lite/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

---

## What's in the pilot

```
contracts/
├── PaymentGateway.sol              # non-custodial USDT/USDC payment router
├── interfaces/
│   └── IPaymentGateway.sol         # PaymentReceived event + invoice records
└── mocks/
    └── MockStablecoin.sol          # 6-decimal ERC-20 mock for local USDT/USDC
src/
├── config.ts                       # environment configuration loader
├── webhook.ts                      # HMAC-SHA256 signing, verification & retries
├── listener.ts                     # viem PaymentReceived log poller + cursor
├── server.ts                       # HTTP API (/health, /invoices)
├── index.ts                        # gateway API + block watcher entrypoint
└── webhookDemo.ts                  # sample merchant webhook receiver
test/
├── PaymentGateway.t.sol            # Solidity tests (Foundry-style via Hardhat 3)
└── gateway.test.ts                 # Webhook signing, retry & API tests
ignition/modules/PaymentGateway.ts  # local deployment (Mock USDT, USDC & gateway)
```

## Quick start

Requires Node.js 22+.

```bash
npm install

npm run build          # compile contracts + TypeScript typecheck
npm test               # run Solidity & webhook/API tests
npm run deploy:local   # deploy Mock USDT, Mock USDC & PaymentGateway locally
```

### Run the self-hosted webhook gateway locally

```bash
cp .env.example .env
# 1. Start a local Hardhat node & deploy Ignition module, then set GATEWAY_ADDRESS, USDT_ADDRESS, USDC_ADDRESS in .env
npx hardhat node
npx hardhat ignition deploy ignition/modules/PaymentGateway.ts --network localhost

# 2. Start the sample merchant webhook receiver (port 4000)
npm run demo:webhook

# 3. Start the gateway HTTP API + PaymentReceived watcher (port 3000)
npm start
```

---

## How self-hosted payments & webhooks work in one picture

Customers pay directly into `PaymentGateway`, which forwards funds immediately to your `treasury` using `SafeERC20` (supporting non-standard `transferFrom` implementations like mainnet USDT) and emits `PaymentReceived`:

```solidity
function payInvoice(bytes32 invoiceId, address token, uint256 amount) external nonReentrant {
    // 1. Verify allowlisted stablecoin (USDT / USDC) & prevent duplicate invoice settlement
    // 2. Transfer directly from payer -> merchant treasury (zero custody)
    IERC20(token).safeTransferFrom(msg.sender, treasury, amount);
    emit PaymentReceived(invoiceId, msg.sender, token, amount, treasury, block.timestamp);
}
```

The self-hosted watcher polls confirmed blocks via `viem`, prevents double-delivery with a persisted cursor (`data/gateway-state.json`), and delivers an HMAC-SHA256 signed webhook (`X-Gateway-Signature: t=<unix>,v1=<hex>`) with exponential backoff:

```ts
const isValid = verifyWebhookSignature(rawBody, req.headers["x-gateway-signature"], WEBHOOK_SECRET);
```

---

## Pilot vs. production

This repo is intentionally minimal. A real launch needs much more:

| | Pilot (this repo) | Production build by BAF |
| --- | :---: | :---: |
| Non-custodial USDT/USDC `PaymentGateway` | ✅ | ✅ |
| Duplicate invoice replay protection & `SafeERC20` | ✅ | ✅ |
| Self-hosted `viem` log watcher & HMAC webhooks | ✅ | ✅ |
| Multi-chain support (Ethereum, Arbitrum, Base, Polygon, Tron, Solana) | | ✅ |
| Gasless EIP-2612 permits, partial payments, refunds & fee splits | | ✅ |
| Per-invoice deterministic deposit addresses (CREATE2 sweepers) | | ✅ |
| Persistent database queue (PostgreSQL/Redis) & dead-letter dashboard | | ✅ |
| Pausable emergency controls, role separation & multisig treasury | | ✅ |
| Fiat on-ramp / off-ramp & accounting export integrations | | ✅ |
| Third-party security audit coordination | | ✅ |

**Planning a launch?** [Talk to Blockchain App Factory](https://www.blockchainappfactory.com/). We've built Web3 products since 2013, including 800+ projects and 90+ token launches.

---

## Security

This is pilot code. It is **not audited** and **not intended for mainnet**.

## License

[MIT](LICENSE)
