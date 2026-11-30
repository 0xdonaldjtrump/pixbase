import { fileURLToPath } from "node:url";
import { configVariable, defineConfig } from "hardhat/config";
import hardhatToolboxViemPlugin from "@nomicfoundation/hardhat-toolbox-viem";

export default defineConfig({
  plugins: [hardhatToolboxViemPlugin],
  solidity: {
    version: "0.8.28",
    // the WASM compiler from npm (works offline and in CI)
    path: fileURLToPath(new URL("./node_modules/solc/soljson.js", import.meta.url)),
    settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: "cancun" },
  },
  networks: {
    hardhatOp: { type: "edr-simulated", chainType: "op", hardfork: "isthmus" },
    // local Base-like chain for testing the app in a browser: npx hardhat node --network local
    local: { type: "edr-simulated", chainId: 8453, chainType: "op", hardfork: "isthmus" },
    base: { type: "http", chainType: "op", url: "https://mainnet.base.org", chainId: 8453 },
    baseSepolia: { type: "http", chainType: "op", url: "https://sepolia.base.org", chainId: 84532 },
  },
  verify: {
    etherscan: { apiKey: configVariable("ETHERSCAN_API_KEY") },
  },
});
