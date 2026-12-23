import type { Address } from "viem";

export interface GatewayConfig {
  port: number;
  rpcUrl: string;
  chainId: number;
  gatewayAddress: Address;
  usdtAddress: Address;
  usdcAddress: Address;
  webhookUrl: string;
  webhookSecret: string;
  confirmations: bigint;
  pollIntervalMs: number;
  startBlock: bigint;
  stateFile: string;
}

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as Address;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): GatewayConfig {
  return {
    port: Number(env.PORT ?? "3000"),
    rpcUrl: env.RPC_URL ?? "http://127.0.0.1:8545",
    chainId: Number(env.CHAIN_ID ?? "31337"),
    gatewayAddress: (env.GATEWAY_ADDRESS ?? ZERO_ADDRESS) as Address,
    usdtAddress: (env.USDT_ADDRESS ?? ZERO_ADDRESS) as Address,
    usdcAddress: (env.USDC_ADDRESS ?? ZERO_ADDRESS) as Address,
    webhookUrl: env.WEBHOOK_URL ?? "http://127.0.0.1:4000/webhooks/crypto",
    webhookSecret: env.WEBHOOK_SECRET ?? "dev-webhook-secret-change-me",
    confirmations: BigInt(env.CONFIRMATIONS ?? "1"),
    pollIntervalMs: Number(env.POLL_INTERVAL_MS ?? "2000"),
    startBlock: BigInt(env.START_BLOCK ?? "0"),
    stateFile: env.STATE_FILE ?? "./data/gateway-state.json",
  };
}
