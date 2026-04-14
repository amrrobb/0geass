import { ethers } from "ethers";
import { createRequire } from "module";
import { initCompute, setupComputeProvider, getGovernanceDecision } from "./compute.js";
import type { AgentConfig, Proposal, VoteRecord } from "./types.js";

const GOV_ABI = [
  "function proposalCount() view returns (uint256)",
  "function getProposal(uint256) view returns (string, address, uint256, uint256, uint8, uint256, uint256, uint256, bool)",
  "function commitVote(uint256 proposalId, bytes32 commitHash)",
  "function revealVote(uint256 proposalId, uint8 vote, bytes32 salt)",
  "function tallyVotes(uint256 proposalId)",
  "function registerAttestation(uint256 proposalId, address voter, bytes32 storageRootHash)",
  "function getCommitHash(uint256 proposalId, address voter) view returns (bytes32)",
  "event ProposalCreated(uint256 indexed proposalId, address indexed creator, string description, uint256 votingDeadline, uint256 revealDeadline)",
  "event VoteCommitted(uint256 indexed proposalId, address indexed voter, bytes32 commitHash)",
  "event VoteRevealed(uint256 indexed proposalId, address indexed voter, uint8 vote)",
];

let running = true;
const voteRecords: Map<number, VoteRecord> = new Map();

export async function runAgent(config: AgentConfig) {
  const provider = new ethers.JsonRpcProvider(config.rpcUrl);
  const wallet = new ethers.Wallet(config.privateKey, provider);
  const gov = new ethers.Contract(config.governorAddress, GOV_ABI, wallet);

  console.log(`[agent] Starting 0Geass governance agent...`);
  console.log(`[agent] Wallet: ${wallet.address}`);
  console.log(`[agent] Governor: ${config.governorAddress}`);
  console.log(`[agent] Values: "${config.userValues.slice(0, 60)}..."`);

  await initCompute(wallet, config.computeProviderAddress);
  if (process.env.MOCK_COMPUTE !== "true") {
    await setupComputeProvider(config.computeProviderAddress);
  }

  // Init storage
  const { Indexer, MemData } = await import("@0gfoundation/0g-ts-sdk");
  const indexer = new Indexer(config.storageIndexerUrl);

  console.log(`[agent] Entering governance loop (interval: ${config.pollInterval}ms)...\n`);

  while (running) {
    try {
      const count = Number(await gov.proposalCount());

      for (let i = 0; i < count; i++) {
        const record = voteRecords.get(i);
        const [desc, creator, vDeadline, rDeadline, status, forV, againstV, abstainV, tallied] = await gov.getProposal(i);
        const now = Math.floor(Date.now() / 1000);

        const proposal: Proposal = {
          id: i, description: desc, creator, votingDeadline: Number(vDeadline),
          revealDeadline: Number(rDeadline), status, forVotes: Number(forV),
          againstVotes: Number(againstV), abstainVotes: Number(abstainV), tallied,
        };

        // Phase 1: Commit (during voting period)
        if (now <= proposal.votingDeadline && (!record || !record.committed)) {
          console.log(`\n[agent] === Proposal #${i}: "${desc.slice(0, 50)}..." ===`);

          // Get decision from TEE
          const { decision, attestation } = await getGovernanceDecision(config.computeProviderAddress, proposal, config.userValues);

          // Generate salt and commit hash
          const salt = ethers.randomBytes(32);
          const saltHex = ethers.hexlify(salt);
          const commitHash = ethers.keccak256(ethers.solidityPacked(["uint256", "uint8", "bytes32"], [i, decision.vote, saltHex]));

          // Commit on-chain
          try {
            const tx = await gov.commitVote(i, commitHash);
            await tx.wait();
            console.log(`[agent] Vote committed for proposal #${i} (hash: ${commitHash.slice(0, 10)}...)`);
          } catch (e: any) {
            if (e.message?.includes("Already committed")) {
              console.log(`[agent] Already committed for proposal #${i}, skipping`);
              continue;
            }
            throw e;
          }

          // Store encrypted reasoning on 0G Storage
          let attestationRoot = ethers.ZeroHash;
          try {
            const reasoningData = JSON.stringify({
              proposalId: i, proposal: desc, decision, attestation,
              userValues: config.userValues, timestamp: Date.now(),
            });
            const bytes = new TextEncoder().encode(reasoningData);
            const memData = new MemData(bytes);
            const [tree] = await memData.merkleTree();
            attestationRoot = tree?.rootHash() ?? ethers.ZeroHash;
            await indexer.upload(memData, config.rpcUrl, wallet);
            console.log(`[agent] Reasoning stored on 0G Storage: ${attestationRoot.slice(0, 10)}...`);

            // Register attestation on-chain
            const regTx = await gov.registerAttestation(i, wallet.address, attestationRoot);
            await regTx.wait();
          } catch (e: any) {
            console.log(`[agent] Storage/attestation note: ${e.message?.slice(0, 80)}`);
          }

          voteRecords.set(i, {
            proposalId: i, vote: decision.vote, salt: saltHex, commitHash,
            attestationRoot, committed: true, revealed: false,
          });
        }

        // Phase 2: Reveal (after voting deadline, before reveal deadline)
        if (record && record.committed && !record.revealed && now > proposal.votingDeadline && now <= proposal.revealDeadline) {
          try {
            const tx = await gov.revealVote(i, record.vote, record.salt);
            await tx.wait();
            record.revealed = true;
            console.log(`[agent] Vote REVEALED for proposal #${i}: ${["AGAINST","FOR","ABSTAIN"][record.vote]}`);
          } catch (e: any) {
            if (!e.message?.includes("Already revealed")) {
              console.log(`[agent] Reveal error for #${i}: ${e.message?.slice(0, 80)}`);
            }
          }
        }

        // Phase 3: Tally (after reveal deadline)
        if (now > proposal.revealDeadline && !proposal.tallied) {
          try {
            const tx = await gov.tallyVotes(i);
            await tx.wait();
            console.log(`[agent] Proposal #${i} tallied: FOR=${proposal.forVotes} AGAINST=${proposal.againstVotes}`);
          } catch {}
        }
      }
    } catch (e: any) {
      console.error(`[agent] Cycle error: ${e.message?.slice(0, 100)}`);
    }

    await new Promise(r => setTimeout(r, config.pollInterval));
  }
}

process.on("SIGINT", () => { running = false; });
process.on("SIGTERM", () => { running = false; });
