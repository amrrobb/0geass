import dotenv from "dotenv";
import { runAgent } from "./agent.js";
import type { AgentConfig } from "./types.js";

dotenv.config();

function env(key: string, fallback?: string): string {
  const value = process.env[key] || fallback;
  if (!value) throw new Error(`Missing env var: ${key}`);
  return value;
}

async function main() {
  console.log("╔═══════════════════════════════════════╗");
  console.log("║    0GEASS — Private Governance Agent   ║");
  console.log("║   Autonomous · Private · Bribe-Proof   ║");
  console.log("╚═══════════════════════════════════════╝");
  console.log();

  const config: AgentConfig = {
    privateKey: env("PRIVATE_KEY"),
    rpcUrl: env("RPC_URL", "https://evmrpc-testnet.0g.ai"),
    computeProviderAddress: env("COMPUTE_PROVIDER_ADDRESS", "0xa48f01287233509FD694a22Bf840225062E67836"),
    storageIndexerUrl: env("STORAGE_INDEXER_URL", "https://indexer-storage-testnet-turbo.0g.ai"),
    governorAddress: env("GOVERNOR_ADDRESS"),
    tokenAddress: env("TOKEN_ADDRESS"),
    pollInterval: parseInt(env("POLL_INTERVAL", "10000")),
    userValues: env("USER_VALUES", "Prioritize protocol security and sustainability."),
  };

  await runAgent(config);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
