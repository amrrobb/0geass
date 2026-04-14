// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "../src/GeassToken.sol";
import "../src/GeassGovernor.sol";

contract Deploy is Script {
    function run() external {
        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerPrivateKey);

        vm.startBroadcast(deployerPrivateKey);

        GeassToken token = new GeassToken();
        console.log("GeassToken:", address(token));

        GeassGovernor gov = new GeassGovernor();
        console.log("GeassGovernor:", address(gov));

        // Create sample proposals for demo
        gov.createProposal("Increase protocol treasury allocation from 5% to 10%", 300, 300);
        gov.createProposal("Fund security audit for v2 contracts ($50K USDC)", 300, 300);
        gov.createProposal("Reduce validator minimum stake from 100K to 50K GEASS", 300, 300);
        console.log("3 sample proposals created (5min vote + 5min reveal)");

        vm.stopBroadcast();

        console.log("\n=== 0GEASS DEPLOYMENT COMPLETE ===");
        console.log("Network: 0G Galileo Testnet (16602)");
        console.log("Deployer:", deployer);
        console.log("GeassToken:", address(token));
        console.log("GeassGovernor:", address(gov));
    }
}
