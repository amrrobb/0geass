# 0Geass — Private Autonomous DAO Governance Agent

An autonomous AI agent that privately reasons about DAO proposals inside 0G's TEE compute, votes via commit-reveal, and stores encrypted reasoning on 0G Storage. Bribery is pointless — no one can verify how the agent voted until the reveal phase.

## The Problem

DAO governance is broken by transparency:
- **Vote buying/bribery**: Bribers can verify compliance on-chain
- **Social pressure**: Whales signal by voting first, influencing smaller holders
- **Voter apathy**: Reading proposals and voting is tedious — most token holders don't bother

## The Solution

0Geass is an autonomous AI agent that:
1. **Monitors** DAO proposals on 0G Chain
2. **Reasons** about them privately inside TEE (no one sees the logic)
3. **Votes** via commit-reveal (hash only visible during voting, revealed after deadline)
4. **Proves** every decision with TEE attestation stored on 0G Storage

The result: bribery is cryptographically pointless. You can't verify how the agent voted until it's too late.

## Architecture

```
User configures governance values
  "Prioritize security, oppose inflation"
        │
        ▼
┌──────────────────────────────────────┐
│ Autonomous Agent (Node.js/TypeScript) │
│                                       │
│ 1. Monitor proposals on 0G Chain      │
│ 2. Reason via 0G Compute (TEE)        │
│ 3. Commit encrypted vote on-chain     │
│ 4. Store reasoning on 0G Storage      │
│ 5. Auto-reveal after voting deadline  │
│ 6. Tally results                      │
└──────────────────────────────────────┘
        │
        ▼
┌──────────────────────────────────────┐
│ 0G Chain (Galileo Testnet)            │
│                                       │
│ GeassGovernor:                        │
│  - createProposal()                   │
│  - commitVote(hash)  ← only hash      │
│  - revealVote(vote, salt)  ← after    │
│  - tallyVotes()          deadline     │
│  - registerAttestation() ← 0G Storage │
└──────────────────────────────────────┘
```

## 0G Components Used

| Component | Usage |
|-----------|-------|
| **0G Chain** | Governance contracts, commit-reveal voting, attestation registry |
| **0G Compute (TEE)** | AI reasoning about proposals — sealed inside TEE, no one sees the logic |
| **0G Storage** | Encrypted reasoning stored with Merkle root on-chain — revealed after voting |

## Deployed Contracts (0G Galileo Testnet)

| Contract | Address | Explorer |
|----------|---------|----------|
| GeassToken | `0xEfA79f90A2a9400A32De384b742d22524c4A69d5` | [View](https://chainscan-galileo.0g.ai/address/0xEfA79f90A2a9400A32De384b742d22524c4A69d5) |
| GeassGovernor | `0x05E8e5b32a22ACE9696d432125Bf96a4C64f699b` | [View](https://chainscan-galileo.0g.ai/address/0x05E8e5b32a22ACE9696d432125Bf96a4C64f699b) |

## How Bribery Resistance Works

```
During Voting Period:
  On-chain: commitHash = 0xd8120b95...
  Briber sees: a hash. Knows NOTHING about the vote.
  Bribe value: ZERO (can't verify compliance)

After Reveal:
  On-chain: vote = AGAINST, reasoning = "Opposes inflationary..."
  TEE attestation: verified on 0G Storage
  Too late to bribe. Vote is final.
```

## Quick Start

### 1. Deploy Contracts
```bash
cp .env.example .env  # Add private key
source .env
forge script script/Deploy.s.sol --rpc-url $RPC_URL --private-key $PRIVATE_KEY --broadcast
```

### 2. Run Agent
```bash
cd agent
cp .env.example .env  # Fill contract addresses + governance values
npm install
npm run start
```

### 3. Run Tests
```bash
forge test -vv  # 11 tests
```

## Tech Stack

- **Contracts**: Solidity 0.8.24, Foundry, OpenZeppelin
- **Agent**: TypeScript, ethers.js v6, `@0glabs/0g-serving-broker`, `@0gfoundation/0g-ts-sdk`
- **Chain**: 0G Galileo Testnet (16602)

## Project Structure

```
0geass/
├── src/
│   ├── GeassToken.sol        # Governance token (ERC-20)
│   └── GeassGovernor.sol     # Commit-reveal governance + attestation
├── test/
│   └── GeassGovernor.t.sol   # 11 tests
├── script/
│   └── Deploy.s.sol
└── agent/
    └── src/
        ├── compute.ts        # 0G Compute TEE integration
        ├── agent.ts          # Autonomous governance loop
        ├── types.ts
        └── index.ts
```

## License

MIT
