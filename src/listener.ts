import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createPublicClient, formatUnits, http, parseAbiItem, type Address, type PublicClient } from "viem";
import type { GatewayConfig } from "./config.ts";
import { deliverWebhook, type PaymentWebhookEvent } from "./webhook.ts";

export const PAYMENT_RECEIVED_EVENT = parseAbiItem(
  "event PaymentReceived(bytes32 indexed invoiceId, address indexed payer, address indexed token, uint256 amount, address treasury, uint256 timestamp)",
);

export const PAYMENT_GATEWAY_ABI = [
  PAYMENT_RECEIVED_EVENT,
  parseAbiItem("function isInvoicePaid(bytes32 invoiceId) view returns (bool)"),
  parseAbiItem(
    "function getPayment(bytes32 invoiceId) view returns ((address payer, address token, uint256 amount, uint64 paidAt, bool settled))",
  ),
] as const;

export interface InvoiceMetadata {
  invoiceId: `0x${string}`;
  orderId: string;
  token: "USDT" | "USDC";
  tokenAddress: Address;
  amountRaw: string;
  amountFormatted: string;
  createdAt: string;
}

interface PersistedState {
  lastProcessedBlock: string;
  deliveredIds: string[];
}

export class PaymentWatcher {
  readonly client: PublicClient;
  private readonly config: GatewayConfig;
  private readonly invoiceStore: Map<string, InvoiceMetadata>;
  private lastProcessedBlock: bigint;
  private deliveredIds: Set<string>;
  private timer: NodeJS.Timeout | undefined;
  private polling = false;

  constructor(config: GatewayConfig, invoiceStore: Map<string, InvoiceMetadata>) {
    this.config = config;
    this.invoiceStore = invoiceStore;
    this.client = createPublicClient({
      transport: http(config.rpcUrl),
    });

    const loaded = this.loadState();
    this.lastProcessedBlock = loaded ? BigInt(loaded.lastProcessedBlock) : config.startBlock;
    this.deliveredIds = new Set(loaded?.deliveredIds ?? []);
  }

  getLastProcessedBlock(): bigint {
    return this.lastProcessedBlock;
  }

  start(): void {
    if (this.timer) return;
    void this.pollOnce();
    this.timer = setInterval(() => {
      void this.pollOnce();
    }, this.config.pollIntervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  async pollOnce(): Promise<number> {
    if (this.polling) return 0;
    this.polling = true;

    try {
      const latestBlock = await this.client.getBlockNumber();
      const confirmedTip =
        latestBlock >= this.config.confirmations ? latestBlock - this.config.confirmations : 0n;

      if (confirmedTip <= this.lastProcessedBlock) {
        return 0;
      }

      const fromBlock = this.lastProcessedBlock === 0n ? 0n : this.lastProcessedBlock + 1n;
      const logs = await this.client.getLogs({
        address: this.config.gatewayAddress,
        event: PAYMENT_RECEIVED_EVENT,
        fromBlock,
        toBlock: confirmedTip,
      });

      let deliveredCount = 0;
      for (const log of logs) {
        const key = `${log.transactionHash}:${log.logIndex}`;
        if (this.deliveredIds.has(key)) continue;

        const { invoiceId, payer, token, amount, treasury, timestamp } = log.args;
        if (!invoiceId || !payer || !token || amount === undefined || !treasury || timestamp === undefined) {
          continue;
        }

        const symbol = this.resolveSymbol(token);
        const metadata = this.invoiceStore.get(invoiceId.toLowerCase());

        const eventPayload: PaymentWebhookEvent = {
          event: "payment.received",
          invoiceId,
          externalOrderId: metadata?.orderId,
          payer,
          token,
          symbol,
          amount: amount.toString(),
          formattedAmount: formatUnits(amount, 6),
          decimals: 6,
          treasury,
          txHash: log.transactionHash,
          blockNumber: log.blockNumber.toString(),
          confirmations: Number(latestBlock - log.blockNumber),
          timestamp: Number(timestamp),
        };

        await deliverWebhook(this.config.webhookUrl, eventPayload, this.config.webhookSecret);
        this.deliveredIds.add(key);
        deliveredCount++;
      }

      this.lastProcessedBlock = confirmedTip;
      this.saveState();
      return deliveredCount;
    } finally {
      this.polling = false;
    }
  }

  private resolveSymbol(token: Address): "USDT" | "USDC" | "UNKNOWN" {
    const normalized = token.toLowerCase();
    if (normalized === this.config.usdtAddress.toLowerCase()) return "USDT";
    if (normalized === this.config.usdcAddress.toLowerCase()) return "USDC";
    return "UNKNOWN";
  }

  private loadState(): PersistedState | undefined {
    if (!this.config.stateFile || !existsSync(this.config.stateFile)) return undefined;
    try {
      return JSON.parse(readFileSync(this.config.stateFile, "utf8")) as PersistedState;
    } catch {
      return undefined;
    }
  }

  private saveState(): void {
    if (!this.config.stateFile) return;
    mkdirSync(dirname(this.config.stateFile), { recursive: true });
    const state: PersistedState = {
      lastProcessedBlock: this.lastProcessedBlock.toString(),
      deliveredIds: Array.from(this.deliveredIds).slice(-1000),
    };
    writeFileSync(this.config.stateFile, JSON.stringify(state, null, 2));
  }
}
