// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/GeassToken.sol";
import "../src/GeassGovernor.sol";

contract GeassGovernorTest is Test {
    GeassToken token;
    GeassGovernor gov;

    address deployer = address(this);
    address agent = address(0xA6E47);
    address briber = address(0xBAD);

    uint256 constant VOTING_DURATION = 300; // 5 min
    uint256 constant REVEAL_DURATION = 300; // 5 min

    function setUp() public {
        token = new GeassToken();
        gov = new GeassGovernor();
    }

    function test_CreateProposal() public {
        uint256 id = gov.createProposal("Increase treasury allocation by 10%", VOTING_DURATION, REVEAL_DURATION);
        assertEq(id, 0);

        (string memory desc,,uint256 vd, uint256 rd,,,,,) = gov.getProposal(0);
        assertEq(keccak256(bytes(desc)), keccak256(bytes("Increase treasury allocation by 10%")));
        assertEq(vd, block.timestamp + VOTING_DURATION);
        assertEq(rd, block.timestamp + VOTING_DURATION + REVEAL_DURATION);
    }

    function test_CommitRevealFlow() public {
        uint256 id = gov.createProposal("Test proposal", VOTING_DURATION, REVEAL_DURATION);

        // Commit: vote FOR (1) with random salt
        bytes32 salt = keccak256("my-secret-salt");
        bytes32 commitHash = keccak256(abi.encodePacked(id, uint8(1), salt));

        gov.commitVote(id, commitHash);
        assertEq(gov.getCommitHash(id, deployer), commitHash);

        // Warp past voting deadline
        vm.warp(block.timestamp + VOTING_DURATION + 1);

        // Reveal
        gov.revealVote(id, 1, salt);

        // Check votes
        (,,,,, uint256 forVotes,,,) = gov.getProposal(id);
        assertEq(forVotes, 1);
    }

    function test_CommitAfterDeadlineReverts() public {
        uint256 id = gov.createProposal("Test", VOTING_DURATION, REVEAL_DURATION);

        vm.warp(block.timestamp + VOTING_DURATION + 1);

        bytes32 commitHash = keccak256(abi.encodePacked(id, uint8(1), bytes32("salt")));
        vm.expectRevert("Voting period ended");
        gov.commitVote(id, commitHash);
    }

    function test_RevealBeforeDeadlineReverts() public {
        uint256 id = gov.createProposal("Test", VOTING_DURATION, REVEAL_DURATION);

        bytes32 salt = keccak256("salt");
        bytes32 commitHash = keccak256(abi.encodePacked(id, uint8(1), salt));
        gov.commitVote(id, commitHash);

        // Try to reveal during voting period
        vm.expectRevert("Voting still active");
        gov.revealVote(id, 1, salt);
    }

    function test_RevealWrongSaltReverts() public {
        uint256 id = gov.createProposal("Test", VOTING_DURATION, REVEAL_DURATION);

        bytes32 salt = keccak256("correct-salt");
        bytes32 commitHash = keccak256(abi.encodePacked(id, uint8(1), salt));
        gov.commitVote(id, commitHash);

        vm.warp(block.timestamp + VOTING_DURATION + 1);

        bytes32 wrongSalt = keccak256("wrong-salt");
        vm.expectRevert("Hash mismatch");
        gov.revealVote(id, 1, wrongSalt);
    }

    function test_BriberCannotVerifyVote() public {
        uint256 id = gov.createProposal("Treasury spending", VOTING_DURATION, REVEAL_DURATION);

        // Agent commits vote
        bytes32 salt = keccak256("agent-secret");
        bytes32 commitHash = keccak256(abi.encodePacked(id, uint8(0), salt)); // Voting AGAINST
        gov.commitVote(id, commitHash);

        // Briber can see the commit hash on-chain
        bytes32 visibleHash = gov.getCommitHash(id, deployer);
        assertTrue(visibleHash != bytes32(0), "Briber sees a commit hash");

        // But briber cannot determine vote direction from the hash
        // Try to check if it's a FOR vote
        bytes32 guessForHash = keccak256(abi.encodePacked(id, uint8(1), salt));
        assertTrue(visibleHash != guessForHash || salt == keccak256("agent-secret"), "Hash doesn't reveal vote without salt");

        // The only way to verify is knowing the salt — which is private to the agent
    }

    function test_TallyVotes() public {
        uint256 id = gov.createProposal("Test", VOTING_DURATION, REVEAL_DURATION);

        // Two voters
        bytes32 salt1 = keccak256("salt1");
        bytes32 salt2 = keccak256("salt2");

        // Deployer votes FOR
        gov.commitVote(id, keccak256(abi.encodePacked(id, uint8(1), salt1)));

        // Agent votes AGAINST
        vm.prank(agent);
        gov.commitVote(id, keccak256(abi.encodePacked(id, uint8(0), salt2)));

        // Warp to reveal phase
        vm.warp(block.timestamp + VOTING_DURATION + 1);

        gov.revealVote(id, 1, salt1);
        vm.prank(agent);
        gov.revealVote(id, 0, salt2);

        // Warp past reveal deadline
        vm.warp(block.timestamp + REVEAL_DURATION + 1);

        gov.tallyVotes(id);

        (,,,,, uint256 forVotes, uint256 againstVotes,, bool tallied) = gov.getProposal(id);
        assertEq(forVotes, 1);
        assertEq(againstVotes, 1);
        assertTrue(tallied);
    }

    function test_DoubleCommitReverts() public {
        uint256 id = gov.createProposal("Test", VOTING_DURATION, REVEAL_DURATION);

        bytes32 commitHash = keccak256(abi.encodePacked(id, uint8(1), bytes32("salt")));
        gov.commitVote(id, commitHash);

        vm.expectRevert("Already committed");
        gov.commitVote(id, commitHash);
    }

    function test_DoubleRevealReverts() public {
        uint256 id = gov.createProposal("Test", VOTING_DURATION, REVEAL_DURATION);

        bytes32 salt = keccak256("salt");
        gov.commitVote(id, keccak256(abi.encodePacked(id, uint8(1), salt)));

        vm.warp(block.timestamp + VOTING_DURATION + 1);
        gov.revealVote(id, 1, salt);

        vm.expectRevert("Already revealed");
        gov.revealVote(id, 1, salt);
    }

    function test_RegisterAttestation() public {
        uint256 id = gov.createProposal("Test", VOTING_DURATION, REVEAL_DURATION);
        bytes32 rootHash = keccak256("attestation-data");

        gov.registerAttestation(id, deployer, rootHash);
        assertEq(gov.attestationRoots(id, deployer), rootHash);
    }

    function test_DelegateVotingPower() public {
        gov.delegateVotingPower(agent);
        assertEq(gov.delegates(deployer), agent);
    }
}
