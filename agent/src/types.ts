export interface Proposal {
  id: number;
  description: string;
  creator: string;
  votingDeadline: number;
  revealDeadline: number;
  status: number;
  forVotes: number;
  againstVotes: number;
  abstainVotes: number;
  tallied: boolean;
}

export interface GovernanceDecision {
  vote: 0 | 1 | 2; // Against, For, Abstain
  reasoning: string;
  confidence: number;
}

export interface VoteRecord {
  proposalId: number;
  vote: number;
  salt: string;
  commitHash: string;
  attestationRoot: string;
  committed: boolean;
  revealed: boolean;
}

export interface AgentConfig {
  privateKey: string;
  rpcUrl: string;
  computeProviderAddress: string;
  storageIndexerUrl: string;
  governorAddress: string;
  tokenAddress: string;
  pollInterval: number;
  userValues: string;
}
