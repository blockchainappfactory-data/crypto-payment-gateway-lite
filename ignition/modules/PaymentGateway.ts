import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";
import { parseUnits } from "viem";

/**
 * Deploys mock USDT/USDC (6 decimals) and the PaymentGateway to a local network.
 * For testnet/mainnet deployments, pass real USDT/USDC addresses via parameters.
 */
export default buildModule("PaymentGatewayModule", (m) => {
  const owner = m.getAccount(0);
  const treasury = m.getParameter("treasury", owner);

  const usdt = m.contract(
    "MockStablecoin",
    ["Tether USD", "USDT", 6, parseUnits("1000000", 6), owner],
    { id: "MockUSDT" },
  );

  const usdc = m.contract(
    "MockStablecoin",
    ["USD Coin", "USDC", 6, parseUnits("1000000", 6), owner],
    { id: "MockUSDC" },
  );

  const gateway = m.contract("PaymentGateway", [treasury, [usdt, usdc], owner]);

  return { usdt, usdc, gateway };
});
