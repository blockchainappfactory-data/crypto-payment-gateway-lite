import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { loadConfig } from "../src/config.ts";
import { PaymentWatcher, type InvoiceMetadata } from "../src/listener.ts";
import { createGatewayServer, createInvoiceId } from "../src/server.ts";
import {
  deliverWebhook,
  signWebhookPayload,
  verifyWebhookSignature,
  type PaymentWebhookEvent,
} from "../src/webhook.ts";

describe("webhook signing and delivery", () => {
  it("signs and verifies HMAC-SHA256 webhook payloads", () => {
    const secret = "test-secret-123";
    const payload = JSON.stringify({ event: "payment.received", amount: "25000000" });
    const now = 1_700_000_000;

    const { signatureHeader } = signWebhookPayload(payload, secret, now);

    assert.equal(verifyWebhookSignature(payload, signatureHeader, secret, 300, now + 10), true);
    assert.equal(verifyWebhookSignature(`${payload} `, signatureHeader, secret, 300, now + 10), false);
    assert.equal(verifyWebhookSignature(payload, signatureHeader, "wrong-secret", 300, now + 10), false);
    assert.equal(verifyWebhookSignature(payload, signatureHeader, secret, 60, now + 120), false);
  });

  it("retries failed deliveries and attaches a valid signature", async () => {
    const secret = "retry-secret";
    let attempts = 0;
    let verifiedOnServer = false;

    const receiver = createServer(async (req, res) => {
      attempts++;
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const body = Buffer.concat(chunks).toString("utf8");
      const sig = req.headers["x-gateway-signature"];

      if (attempts === 1) {
        res.writeHead(500).end("temporary failure");
        return;
      }

      verifiedOnServer = verifyWebhookSignature(
        body,
        typeof sig === "string" ? sig : undefined,
        secret,
      );
      res.writeHead(200).end("ok");
    });

    await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", resolve));
    const port = (receiver.address() as AddressInfo).port;

    try {
      const event: PaymentWebhookEvent = {
        event: "payment.received",
        invoiceId: createInvoiceId("order-retry-1"),
        externalOrderId: "order-retry-1",
        payer: "0x1111111111111111111111111111111111111111",
        token: "0x2222222222222222222222222222222222222222",
        symbol: "USDC",
        amount: "49990000",
        formattedAmount: "49.99",
        decimals: 6,
        treasury: "0x3333333333333333333333333333333333333333",
        txHash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        blockNumber: "12",
        confirmations: 1,
        timestamp: 1_700_000_000,
      };

      const result = await deliverWebhook(
        `http://127.0.0.1:${port}/webhooks/crypto`,
        event,
        secret,
        { maxAttempts: 3, baseDelayMs: 25 },
      );

      assert.equal(result.status, 200);
      assert.equal(result.attempts, 2);
      assert.equal(verifiedOnServer, true);
    } finally {
      await new Promise<void>((resolve) => receiver.close(() => resolve()));
    }
  });
});

describe("gateway HTTP API", () => {
  it("creates 6-decimal USDT/USDC checkout invoices and serves health", async () => {
    const config = loadConfig({
      GATEWAY_ADDRESS: "0x1111111111111111111111111111111111111111",
      USDC_ADDRESS: "0x2222222222222222222222222222222222222222",
      USDT_ADDRESS: "0x3333333333333333333333333333333333333333",
      STATE_FILE: "",
    });
    const store = new Map<string, InvoiceMetadata>();
    const watcher = new PaymentWatcher(config, store);
    const server = createGatewayServer(config, watcher, store);

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const healthRes = await fetch(`${baseUrl}/health`);
      assert.equal(healthRes.status, 200);
      const healthJson = (await healthRes.json()) as { status: string; gatewayAddress: string };
      assert.equal(healthJson.status, "ok");
      assert.equal(healthJson.gatewayAddress, config.gatewayAddress);

      const createRes = await fetch(`${baseUrl}/invoices`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderId: "order-42", token: "USDC", amountUsd: "49.99" }),
      });
      assert.equal(createRes.status, 201);
      const invoiceJson = (await createRes.json()) as {
        invoiceId: string;
        amountRaw: string;
        tokenAddress: string;
      };
      assert.equal(invoiceJson.invoiceId, createInvoiceId("order-42"));
      assert.equal(invoiceJson.amountRaw, "49990000");
      assert.equal(invoiceJson.tokenAddress, config.usdcAddress);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
