import { loadConfig } from "./config.ts";
import { PaymentWatcher, type InvoiceMetadata } from "./listener.ts";
import { createGatewayServer } from "./server.ts";

const config = loadConfig();
const invoiceStore = new Map<string, InvoiceMetadata>();
const watcher = new PaymentWatcher(config, invoiceStore);
const server = createGatewayServer(config, watcher, invoiceStore);

server.listen(config.port, () => {
  console.log(`Crypto Payment Gateway Lite listening on http://127.0.0.1:${config.port}`);
  console.log(`Watching PaymentGateway ${config.gatewayAddress} on ${config.rpcUrl}`);
  watcher.start();
});

const shutdown = () => {
  watcher.stop();
  server.close(() => process.exit(0));
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
