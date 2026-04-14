import { ethers } from "ethers";
import OpenAI from "openai";
import type { Proposal, GovernanceDecision } from "./types.js";

let broker: any = null;
let providerEndpoint: string | null = null;
let providerModel: string | null = null;
const MOCK_MODE = process.env.MOCK_COMPUTE === "true";

export async function initCompute(wallet: ethers.Wallet, providerAddress: string) {
  if (MOCK_MODE) {
    console.log("[compute] Running in MOCK mode");
    return;
  }
  console.log("[compute] Initializing 0G Compute broker...");
  const { createRequire } = await import("module");
  const require = createRequire(import.meta.url);
  const { createZGComputeNetworkBroker } = require("@0glabs/0g-serving-broker");
  broker = await createZGComputeNetworkBroker(wallet);

  const metadata = await broker.inference.getServiceMetadata(providerAddress);
  providerEndpoint = metadata.endpoint;
  providerModel = metadata.model;
  console.log(`[compute] Model: ${providerModel} | Endpoint: ${providerEndpoint}`);
}

export async function setupComputeProvider(providerAddress: string) {
  if (MOCK_MODE || !broker) return;
  try { await broker.ledger.addLedger(3); console.log("[compute] Ledger created"); } catch { console.log("[compute] Ledger exists"); }
  try { await broker.ledger.transferFund(providerAddress, "inference", ethers.parseEther("1.0")); } catch {}
  try { await broker.inference.acknowledgeProviderSigner(providerAddress); } catch {}
}

export async function getGovernanceDecision(
  providerAddress: string,
  proposal: Proposal,
  userValues: string
): Promise<{ decision: GovernanceDecision; attestation: { chatId: string; model: string; isValid: boolean; inputHash: string; outputHash: string } }> {
  if (MOCK_MODE) return getMockDecision(proposal, userValues);

  const prompt = buildPrompt(proposal, userValues);
  const inputHash = ethers.keccak256(ethers.toUtf8Bytes(prompt));

  const headers = await broker.inference.getRequestHeaders(providerAddress);
  const openai = new OpenAI({ baseURL: providerEndpoint!, apiKey: "" });
  const completion = await openai.chat.completions.create(
    { messages: [{ role: "user", content: prompt }], model: providerModel!, temperature: 0.3 },
    { headers: headers as unknown as Record<string, string> }
  );

  const content = completion.choices[0]?.message?.content || "";
  const chatId = completion.id || "";
  const outputHash = ethers.keccak256(ethers.toUtf8Bytes(content));

  let isValid = false;
  try {
    const usageData = completion.usage ? JSON.stringify(completion.usage) : undefined;
    isValid = (await broker.inference.processResponse(providerAddress, chatId, usageData)) === true;
  } catch {}

  const decision = parseDecision(content);
  console.log(`[compute] Decision: ${["AGAINST","FOR","ABSTAIN"][decision.vote]} | TEE: ${isValid} | ${decision.reasoning.slice(0, 60)}`);

  return { decision, attestation: { chatId, model: providerModel!, isValid, inputHash, outputHash } };
}

function buildPrompt(proposal: Proposal, userValues: string): string {
  return `You are an autonomous DAO governance agent. Your governance principles:
${userValues}

Analyze this proposal and decide how to vote:

PROPOSAL #${proposal.id}: "${proposal.description}"
- Created by: ${proposal.creator}
- Voting deadline: ${new Date(proposal.votingDeadline * 1000).toISOString()}

Based on your governance principles, decide: FOR, AGAINST, or ABSTAIN.

Respond in EXACTLY this JSON format:
{ "vote": "FOR" | "AGAINST" | "ABSTAIN", "reasoning": "brief explanation", "confidence": 0.0-1.0 }`;
}

function parseDecision(response: string): GovernanceDecision {
  try {
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("No JSON");
    const parsed = JSON.parse(jsonMatch[0]);
    const voteMap: Record<string, 0 | 1 | 2> = { "AGAINST": 0, "FOR": 1, "ABSTAIN": 2 };
    return {
      vote: voteMap[parsed.vote?.toUpperCase()] ?? 2,
      reasoning: parsed.reasoning || "No reasoning provided",
      confidence: parsed.confidence || 0.5,
    };
  } catch {
    return { vote: 2, reasoning: "Parse error — abstaining", confidence: 0 };
  }
}

function getMockDecision(proposal: Proposal, userValues: string): ReturnType<typeof getGovernanceDecision> {
  const desc = proposal.description.toLowerCase();
  let vote: 0 | 1 | 2 = 2;
  let reasoning: string;

  if (desc.includes("security") || desc.includes("audit")) {
    vote = 1; reasoning = "Aligns with security-first governance principles";
  } else if (desc.includes("increase") && desc.includes("treasury")) {
    vote = 0; reasoning = "Opposes treasury expansion — inflationary risk";
  } else if (desc.includes("reduce") && desc.includes("stake")) {
    vote = 0; reasoning = "Lowering stake requirements weakens security";
  } else {
    vote = 2; reasoning = "Insufficient alignment with governance values — abstaining";
  }

  const prompt = `[MOCK] Proposal: ${proposal.description} | Values: ${userValues}`;
  const inputHash = ethers.keccak256(ethers.toUtf8Bytes(prompt));
  const outputHash = ethers.keccak256(ethers.toUtf8Bytes(reasoning));

  console.log(`[compute:mock] Decision: ${["AGAINST","FOR","ABSTAIN"][vote]} | ${reasoning}`);

  return Promise.resolve({
    decision: { vote, reasoning, confidence: 0.8 },
    attestation: { chatId: `mock-${Date.now()}`, model: "mock-governance-v1", isValid: true, inputHash, outputHash },
  });
}
