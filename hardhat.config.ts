import { existsSync, readFileSync } from 'node:fs';

import fhevmPlugin from '@fhevm/hardhat-plugin-v3';
import hardhatToolboxViemPlugin from '@nomicfoundation/hardhat-toolbox-viem';
import { configVariable, defineConfig } from 'hardhat/config';

import templateTasks from './tasks/index.js';

// Hardhat 3 does not auto-load .env. Load it here so `npm run deploy:bscTestnet` just works.
if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2];
  }
}

const bscTestnetAccounts = process.env.BSC_TESTNET_PRIVATE_KEY ? [process.env.BSC_TESTNET_PRIVATE_KEY] : [];

export default defineConfig({
  plugins: [hardhatToolboxViemPlugin, fhevmPlugin, templateTasks],
  solidity: {
    profiles: {
      default: {
        version: '0.8.27',
      },
      production: {
        version: '0.8.27',
        settings: {
          optimizer: {
            enabled: true,
            runs: 200,
          },
        },
      },
    },
  },
  networks: {
    hardhatMainnet: {
      type: 'edr-simulated',
      chainType: 'l1',
    },
    localhost: {
      type: 'http',
      chainType: 'l1',
      chainId: 31337,
      url: 'http://127.0.0.1:8545',
    },
    sepolia: {
      type: 'http',
      chainType: 'l1',
      chainId: 11155111,
      url: configVariable('SEPOLIA_RPC_URL'),
      accounts: [configVariable('SEPOLIA_PRIVATE_KEY')],
    },
    // BNB Smart Chain testnet: Zama FHEVM is live here (see @zama-fhe/sdk/chains bscTestnet preset).
    bscTestnet: {
      type: 'http',
      chainType: 'l1',
      chainId: 97,
      url: process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com',
      accounts: bscTestnetAccounts,
    },
  },
  verify: {
    etherscan: {
      apiKey: configVariable('ETHERSCAN_API_KEY'),
    },
  },
});
