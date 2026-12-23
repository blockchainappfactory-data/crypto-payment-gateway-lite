import { createServer } from "node:http";
import { verifyWebhookSignature } from "./webhook.ts";

const port = Number(process.env.DEMO_WEBHOOK_PORT ?? "4000");
const secret = process.env.WEBHOOK_SECRET ?? "dev-webhook-secret-change-me";

const server = createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/webhooks/crypto") {
    res.writeHead(404).end();
    return;
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const rawBody = Buffer.concat(chunks).toString("utf8");
  const signature = req.headers["x-gateway-signature"];
  const valid = verifyWebhookSignature(
    rawBody,
    typeof signature === "string" ? signature : undefined,
    secret,
  );

  if (!valid) {
    console.warn("Rejected webhook with invalid signature");
    res.writeHead(401, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Invalid signature" }));
    return;
  }

  const event = JSON.parse(rawBody);
  console.log("Verified payment webhook received:", event);
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ received: true }));
});

server.listen(port, () => {
  console.log(`Demo merchant webhook receiver listening on http://127.0.0.1:${port}/webhooks/crypto`);
});
