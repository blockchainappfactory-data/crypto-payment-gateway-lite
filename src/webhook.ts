import { createHmac, timingSafeEqual } from "node:crypto";

export interface PaymentWebhookEvent {
  event: "payment.received";
  invoiceId: `0x${string}`;
  externalOrderId?: string;
  payer: `0x${string}`;
  token: `0x${string}`;
  symbol: "USDT" | "USDC" | "UNKNOWN";
  amount: string;
  formattedAmount: string;
  decimals: number;
  treasury: `0x${string}`;
  txHash: `0x${string}`;
  blockNumber: string;
  confirmations: number;
  timestamp: number;
}

export interface SignedWebhookHeaders {
  signatureHeader: string;
  timestamp: number;
  signature: string;
}

/**
 * Signs a JSON webhook body using HMAC-SHA256 over `<timestamp>.<payload>`.
 * Emits a `t=<unix_seconds>,v1=<hex_hmac>` header to prevent replay attacks.
 */
export function signWebhookPayload(
  payload: string,
  secret: string,
  timestamp: number = Math.floor(Date.now() / 1000),
): SignedWebhookHeaders {
  const signedContent = `${timestamp}.${payload}`;
  const signature = createHmac("sha256", secret).update(signedContent).digest("hex");
  return {
    signatureHeader: `t=${timestamp},v1=${signature}`,
    timestamp,
    signature,
  };
}

/**
 * Verifies an incoming `X-Gateway-Signature` header against the raw request body.
 */
export function verifyWebhookSignature(
  payload: string,
  signatureHeader: string | undefined,
  secret: string,
  toleranceSeconds = 300,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (!signatureHeader || !secret) return false;

  const parts = Object.fromEntries(
    signatureHeader.split(",").map((part) => {
      const idx = part.indexOf("=");
      return idx === -1 ? [part.trim(), ""] : [part.slice(0, idx).trim(), part.slice(idx + 1).trim()];
    }),
  );

  const timestamp = Number(parts.t);
  const providedSig = parts.v1;
  if (!Number.isFinite(timestamp) || !providedSig) return false;
  if (toleranceSeconds >= 0 && Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    return false;
  }

  const expected = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest();
  const providedBuf = Buffer.from(providedSig, "hex");

  if (providedBuf.length !== expected.length) return false;
  return timingSafeEqual(providedBuf, expected);
}

export interface DeliverOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
}

/**
 * Delivers an HMAC-signed webhook event with exponential backoff retries.
 */
export async function deliverWebhook(
  webhookUrl: string,
  event: PaymentWebhookEvent,
  secret: string,
  options: DeliverOptions = {},
): Promise<{ status: number; attempts: number }> {
  const maxAttempts = options.maxAttempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 500;
  const timeoutMs = options.timeoutMs ?? 5000;

  const body = JSON.stringify(event);
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { signatureHeader } = signWebhookPayload(body, secret);
    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-gateway-event": event.event,
          "x-gateway-signature": signatureHeader,
        },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.ok) {
        return { status: response.status, attempts: attempt };
      }

      lastError = new Error(`Webhook responded with HTTP ${response.status}`);
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        throw lastError;
      }
    } catch (err) {
      lastError = err;
    }

    if (attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * 2 ** (attempt - 1)));
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Webhook delivery failed");
}
