import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { keccak256, parseUnits, stringToHex } from "viem";
import type { GatewayConfig } from "./config.ts";
import { PAYMENT_GATEWAY_ABI, PaymentWatcher, type InvoiceMetadata } from "./listener.ts";

export function createInvoiceId(orderId: string): `0x${string}` {
  return keccak256(stringToHex(orderId));
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

export function createGatewayServer(
  config: GatewayConfig,
  watcher: PaymentWatcher,
  invoiceStore: Map<string, InvoiceMetadata>,
): Server {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

      if (req.method === "GET" && url.pathname === "/health") {
        sendJson(res, 200, {
          status: "ok",
          chainId: config.chainId,
          gatewayAddress: config.gatewayAddress,
          lastProcessedBlock: watcher.getLastProcessedBlock().toString(),
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/invoices") {
        const body = await readJsonBody(req);
        const orderId = typeof body.orderId === "string" ? body.orderId.trim() : "";
        const token = body.token === "USDT" || body.token === "USDC" ? body.token : undefined;
        const amountUsd = typeof body.amountUsd === "string" || typeof body.amountUsd === "number"
          ? String(body.amountUsd)
          : "";

        if (!orderId || !token || !amountUsd) {
          sendJson(res, 400, { error: "orderId, token ('USDT' | 'USDC'), and amountUsd are required" });
          return;
        }

        const amountRaw = parseUnits(amountUsd, 6);
        if (amountRaw <= 0n) {
          sendJson(res, 400, { error: "amountUsd must be greater than 0" });
          return;
        }

        const invoiceId = createInvoiceId(orderId);
        const tokenAddress = token === "USDT" ? config.usdtAddress : config.usdcAddress;
        const metadata: InvoiceMetadata = {
          invoiceId,
          orderId,
          token,
          tokenAddress,
          amountRaw: amountRaw.toString(),
          amountFormatted: amountUsd,
          createdAt: new Date().toISOString(),
        };

        invoiceStore.set(invoiceId.toLowerCase(), metadata);
        sendJson(res, 201, {
          ...metadata,
          chainId: config.chainId,
          gatewayAddress: config.gatewayAddress,
          method: "payInvoice(bytes32 invoiceId, address token, uint256 amount)",
        });
        return;
      }

      if (req.method === "GET" && url.pathname.startsWith("/invoices/")) {
        const rawId = url.pathname.slice("/invoices/".length);
        const invoiceId = (rawId.startsWith("0x") ? rawId : createInvoiceId(rawId)) as `0x${string}`;
        const metadata = invoiceStore.get(invoiceId.toLowerCase());

        let settled = false;
        let onChainPayment: {
          payer: string;
          token: string;
          amount: string;
          paidAt: number;
          settled: boolean;
        } | null = null;

        try {
          const payment = await watcher.client.readContract({
            address: config.gatewayAddress,
            abi: PAYMENT_GATEWAY_ABI,
            functionName: "getPayment",
            args: [invoiceId],
          });
          settled = payment.settled;
          if (payment.settled) {
            onChainPayment = {
              payer: payment.payer,
              token: payment.token,
              amount: payment.amount.toString(),
              paidAt: Number(payment.paidAt),
              settled: payment.settled,
            };
          }
        } catch {
          // RPC unavailable or contract not yet deployed; return local metadata status.
        }

        sendJson(res, 200, {
          invoiceId,
          status: settled ? "paid" : "pending",
          metadata: metadata ?? null,
          payment: onChainPayment,
        });
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (error) {
      sendJson(res, 500, { error: error instanceof Error ? error.message : "Internal error" });
    }
  });
}
