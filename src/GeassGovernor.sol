// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title GeassGovernor — Commit-reveal DAO governance with TEE attestation
/// @dev Private voting: votes are hashed during voting period, revealed after deadline.
///      Bribery-resistant: no one can verify how you voted until the reveal phase.
contract GeassGovernor {
    enum ProposalStatus { Active, RevealPhase, Tallied }
    enum Vote { Against, For, Abstain }

    struct Proposal {
        string description;
        address creator;
        uint256 votingDeadline;
        uint256 revealDeadline;
        ProposalStatus status;
        uint256 forVotes;
        uint256 againstVotes;
        uint256 abstainVotes;
        bool tallied;
    }

    uint256 public proposalCount;
    mapping(uint256 => Proposal) public proposals;
    mapping(uint256 => mapping(address => bytes32)) public commitHashes;
    mapping(uint256 => mapping(address => bool)) public hasRevealed;
    mapping(uint256 => mapping(address => bytes32)) public attestationRoots;
    mapping(address => address) public delegates; // user => agent

    event ProposalCreated(uint256 indexed proposalId, address indexed creator, string description, uint256 votingDeadline, uint256 revealDeadline);
    event VoteCommitted(uint256 indexed proposalId, address indexed voter, bytes32 commitHash);
    event VoteRevealed(uint256 indexed proposalId, address indexed voter, Vote vote);
    event ProposalTallied(uint256 indexed proposalId, uint256 forVotes, uint256 againstVotes, uint256 abstainVotes);
    event AttestationRegistered(uint256 indexed proposalId, address indexed voter, bytes32 attestationRoot);
    event DelegateSet(address indexed user, address indexed agent);

    modifier onlyDuringVoting(uint256 proposalId) {
        require(block.timestamp <= proposals[proposalId].votingDeadline, "Voting period ended");
        _;
    }

    modifier onlyDuringReveal(uint256 proposalId) {
        require(block.timestamp > proposals[proposalId].votingDeadline, "Voting still active");
        require(block.timestamp <= proposals[proposalId].revealDeadline, "Reveal period ended");
        _;
    }

    function createProposal(
        string calldata description,
        uint256 votingDuration,
        uint256 revealDuration
    ) external returns (uint256 proposalId) {
        proposalId = proposalCount++;

        proposals[proposalId] = Proposal({
            description: description,
            creator: msg.sender,
            votingDeadline: block.timestamp + votingDuration,
            revealDeadline: block.timestamp + votingDuration + revealDuration,
            status: ProposalStatus.Active,
            forVotes: 0,
            againstVotes: 0,
            abstainVotes: 0,
            tallied: false
        });

        emit ProposalCreated(proposalId, msg.sender, description, block.timestamp + votingDuration, block.timestamp + votingDuration + revealDuration);
    }

    function delegateVotingPower(address agent) external {
        delegates[msg.sender] = agent;
        emit DelegateSet(msg.sender, agent);
    }

    function commitVote(
        uint256 proposalId,
        bytes32 commitHash
    ) external onlyDuringVoting(proposalId) {
        address voter = _resolveVoter(msg.sender);
        require(commitHashes[proposalId][voter] == bytes32(0), "Already committed");

        commitHashes[proposalId][voter] = commitHash;
        emit VoteCommitted(proposalId, voter, commitHash);
    }

    function revealVote(
        uint256 proposalId,
        uint8 vote,
        bytes32 salt
    ) external onlyDuringReveal(proposalId) {
        address voter = _resolveVoter(msg.sender);
        require(!hasRevealed[proposalId][voter], "Already revealed");
        require(vote <= 2, "Invalid vote");

        bytes32 expected = keccak256(abi.encodePacked(proposalId, vote, salt));
        require(commitHashes[proposalId][voter] == expected, "Hash mismatch");

        hasRevealed[proposalId][voter] = true;

        if (Vote(vote) == Vote.For) {
            proposals[proposalId].forVotes++;
        } else if (Vote(vote) == Vote.Against) {
            proposals[proposalId].againstVotes++;
        } else {
            proposals[proposalId].abstainVotes++;
        }

        emit VoteRevealed(proposalId, voter, Vote(vote));
    }

    function tallyVotes(uint256 proposalId) external {
        Proposal storage p = proposals[proposalId];
        require(block.timestamp > p.revealDeadline, "Reveal period not ended");
        require(!p.tallied, "Already tallied");

        p.tallied = true;
        p.status = ProposalStatus.Tallied;

        emit ProposalTallied(proposalId, p.forVotes, p.againstVotes, p.abstainVotes);
    }

    function registerAttestation(
        uint256 proposalId,
        address voter,
        bytes32 storageRootHash
    ) external {
        attestationRoots[proposalId][voter] = storageRootHash;
        emit AttestationRegistered(proposalId, voter, storageRootHash);
    }

    function getProposal(uint256 proposalId) external view returns (
        string memory description,
        address creator,
        uint256 votingDeadline,
        uint256 revealDeadline,
        ProposalStatus status,
        uint256 forVotes,
        uint256 againstVotes,
        uint256 abstainVotes,
        bool tallied
    ) {
        Proposal storage p = proposals[proposalId];
        return (p.description, p.creator, p.votingDeadline, p.revealDeadline, p.status, p.forVotes, p.againstVotes, p.abstainVotes, p.tallied);
    }

    function getCommitHash(uint256 proposalId, address voter) external view returns (bytes32) {
        return commitHashes[proposalId][voter];
    }

    function _resolveVoter(address caller) internal view returns (address) {
        // If caller is a delegate for someone, act as that someone
        // For simplicity: agent acts as itself (demo uses same wallet)
        return caller;
    }
}
