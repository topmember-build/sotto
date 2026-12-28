// ERC-8004 adapter stub for the Sotto seller agent.
//
// Uses the canonical ERC-8004 registries already deployed on BSC testnet (chain 97); no custom
// contract is deployed. The Identity Registry is an ERC-721: register(agentURI) mints the agent
// its agentId and stores the registration file (a base64 data: URI) on chain. The Reputation
// Registry stores feedback from clients; the agent's own wallet is forbidden from rating itself
// (Self-feedback not allowed), so the buyer wallet records each completed deal.
//
// What is public: the agentId, the registration file, the number of feedback entries and each
// rating. What is not: the agent's private cost model, its bid price, and its volume. A deal's
// volume lives in the agent's cUSDCMock balance (ERC-7984, decryptable by the agent only); the
// feedback file deliberately carries no price and no amount.

import { parseAbi, parseEventLogs } from 'viem';
import { keccak256, toBytes } from 'viem';

export const ERC8004 = {
  chainId: 97,
  identityRegistry: '0x8004A818BFB912233c491871b3d84c89A494BD9e',
  reputationRegistry: '0x8004B663056A597Dffe9eCcC1965A193B7388713',
  agentRegistry: 'eip155:97:0x8004A818BFB912233c491871b3d84c89A494BD9e',
  registrationType: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
  feedbackTag: 'sotto-rfq',
};

export const IDENTITY_ABI = parseAbi([
  'function register(string agentURI) returns (uint256)',
  'function setAgentURI(uint256 agentId, string newURI)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function tokenURI(uint256 tokenId) view returns (string)',
  'function getAgentWallet(uint256 agentId) view returns (address)',
  'event Registered(uint256 indexed agentId, string agentURI, address indexed owner)',
  'event URIUpdated(uint256 indexed agentId, string newURI, address indexed updatedBy)',
]);

export const REPUTATION_ABI = parseAbi([
  'function giveFeedback(uint256 agentId, int128 value, uint8 valueDecimals, string tag1, string tag2, string endpoint, string feedbackURI, bytes32 feedbackHash)',
  'function getClients(uint256 agentId) view returns (address[])',
  'function getLastIndex(uint256 agentId, address clientAddress) view returns (uint64)',
  'function getSummary(uint256 agentId, address[] clientAddresses, string tag1, string tag2) view returns (uint64 count, int128 summaryValue, uint8 summaryValueDecimals)',
  'function readFeedback(uint256 agentId, address clientAddress, uint64 feedbackIndex) view returns (int128 value, uint8 valueDecimals, string tag1, string tag2, bool isRevoked)',
  'event NewFeedback(uint256 indexed agentId, address indexed clientAddress, uint64 feedbackIndex, int128 value, uint8 valueDecimals, string indexed indexedTag1, string tag1, string tag2, string endpoint, string feedbackURI, bytes32 feedbackHash)',
]);

/** Encode a JSON document as a base64 data: URI (stored fully on chain by the registries). */
export function encodeDataUri(doc) {
  return `data:application/json;base64,${Buffer.from(JSON.stringify(doc), 'utf8').toString('base64')}`;
}

/** Decode a data:application/json;base64 URI back into the JSON document. */
export function decodeDataUri(uri) {
  const prefix = 'data:application/json;base64,';
  if (typeof uri !== 'string' || !uri.startsWith(prefix)) throw new Error('not a base64 JSON data URI');
  return JSON.parse(Buffer.from(uri.slice(prefix.length), 'base64').toString('utf8'));
}

/**
 * Build the ERC-8004 registration file for the seller agent. `registrations` is included once the
 * agentId is known (the second transaction, setAgentURI, fills it in).
 */
export function buildRegistration({
  agentId,
  name = 'Sotto Seller Agent',
  description,
  image,
  serviceEndpoint,
  version = '1.0',
} = {}) {
  const doc = {
    type: ERC8004.registrationType,
    name,
    description:
      description ??
      'Sealed-bid seller agent on Sotto (BNB Chain). Watches funded RFQs, prices from a private cost model, and bids encrypted over Zama FHEVM. Bids are sealed; nothing here reveals the model.',
    ...(image ? { image } : {}),
    services: [
      {
        name: 'sotto',
        endpoint: serviceEndpoint ?? 'eip155:97:0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3',
        version,
      },
    ],
    active: true,
    supportedTrust: ['reputation'],
    ...(agentId !== undefined
      ? { registrations: [{ agentRegistry: ERC8004.agentRegistry, agentId: Number(agentId) }] }
      : {}),
  };
  return doc;
}

/**
 * Register the agent on the Identity Registry: register(agentURI) mints the agentId, then
 * setAgentURI writes the same file with the registrations entry filled in. `send` is the
 * caller's transaction helper: send({ address, abi, functionName, args }) -> receipt.
 */
export async function registerAgent({ send, image, serviceEndpoint, log = () => {} }) {
  const baseUri = encodeDataUri(buildRegistration({ image, serviceEndpoint }));
  const registerReceipt = await send({
    address: ERC8004.identityRegistry,
    abi: IDENTITY_ABI,
    functionName: 'register',
    args: [baseUri],
  });
  const registered = parseEventLogs({ abi: IDENTITY_ABI, logs: registerReceipt.logs, eventName: 'Registered' })[0];
  if (!registered) throw new Error('IdentityRegistry.register emitted no Registered event');
  const agentId = registered.args.agentId;
  const registration = buildRegistration({ agentId, image, serviceEndpoint });
  const agentURI = encodeDataUri(registration);
  const uriReceipt = await send({
    address: ERC8004.identityRegistry,
    abi: IDENTITY_ABI,
    functionName: 'setAgentURI',
    args: [agentId, agentURI],
  });
  log(
    `[erc8004] registered agentId ${agentId} (register ${registerReceipt.transactionHash}, setAgentURI ${uriReceipt.transactionHash})`,
  );
  return {
    agentId,
    agentURI,
    registration,
    txs: { register: registerReceipt.transactionHash, setAgentURI: uriReceipt.transactionHash },
  };
}

/** Read an agent identity: ERC-721 owner, agent wallet, stored registration file. */
export async function readIdentity({ read, agentId }) {
  const id = BigInt(agentId);
  const [owner, agentWallet, tokenURI] = await Promise.all([
    read(ERC8004.identityRegistry, IDENTITY_ABI, 'ownerOf', [id]),
    read(ERC8004.identityRegistry, IDENTITY_ABI, 'getAgentWallet', [id]),
    read(ERC8004.identityRegistry, IDENTITY_ABI, 'tokenURI', [id]),
  ]);
  let registration = null;
  try {
    registration = decodeDataUri(tokenURI);
  } catch {
    registration = null;
  }
  return { agentId: Number(id), owner, agentWallet, tokenURI, registration };
}

/**
 * The buyer's "deal completed" attestation. Public: one feedback entry (count + rating + tags).
 * Private: no price, no amount, no days. The returned feedbackHash commits to the JSON above.
 */
export function buildDealFeedback({
  rfqId,
  outcome = 'won',
  rfq = 'eip155:97:0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3',
}) {
  const json = {
    type: 'sotto-deal-feedback-v1',
    rfq: `${rfq}/rfq/${Number(rfqId)}`,
    rfqId: Number(rfqId),
    role: 'seller',
    outcome,
    settled: true,
    volume: 'not disclosed: settled in cUSDCMock (ERC-7984), encrypted on chain',
  };
  const text = JSON.stringify(json);
  return { json, text, uri: encodeDataUri(json), hash: keccak256(toBytes(text)) };
}

/** Buyer records one completed deal for the agent on the Reputation Registry. */
export async function recordDeal({ send, agentId, rfqId, outcome = 'won', value = 100, endpoint, rfq }) {
  const feedback = buildDealFeedback({ rfqId, outcome, rfq });
  const receipt = await send({
    address: ERC8004.reputationRegistry,
    abi: REPUTATION_ABI,
    functionName: 'giveFeedback',
    args: [
      BigInt(agentId),
      value,
      0,
      ERC8004.feedbackTag,
      outcome,
      endpoint ?? `eip155:97:0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3/rfq/${Number(rfqId)}`,
      feedback.uri,
      feedback.hash,
    ],
  });
  // The NewFeedback event indexes a dynamic string (tag1), which some decoders refuse; the
  // transaction already succeeded, so a decode miss falls back to null and callers read the
  // Reputation Registry back with getLastIndex / readFeedback.
  let event = null;
  try {
    event = parseEventLogs({ abi: REPUTATION_ABI, logs: receipt.logs, eventName: 'NewFeedback' })[0] ?? null;
  } catch {
    event = null;
  }
  return {
    txHash: receipt.transactionHash,
    agentId: Number(agentId),
    client: event?.args?.clientAddress ?? null,
    feedbackIndex: event?.args ? Number(event.args.feedbackIndex) : null,
    value,
    valueDecimals: 0,
    tag1: ERC8004.feedbackTag,
    tag2: outcome,
    endpoint: endpoint ?? `eip155:97:0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3/rfq/${Number(rfqId)}`,
    feedbackHash: feedback.hash,
    feedback: feedback.json,
  };
}

/** Public reputation of an agent: client list, deal count, average rating. */
export async function readReputation({ read, agentId }) {
  const id = BigInt(agentId);
  const clients = await read(ERC8004.reputationRegistry, REPUTATION_ABI, 'getClients', [id]);
  let count = 0n;
  let summaryValue = 0n;
  let summaryValueDecimals = 0;
  if (clients.length > 0) {
    [count, summaryValue, summaryValueDecimals] = await read(ERC8004.reputationRegistry, REPUTATION_ABI, 'getSummary', [
      id,
      clients,
      ERC8004.feedbackTag,
      '',
    ]);
  }
  const perClient = [];
  for (const client of clients) {
    const lastIndex = await read(ERC8004.reputationRegistry, REPUTATION_ABI, 'getLastIndex', [id, client]);
    perClient.push({ client, lastIndex: Number(lastIndex) });
  }
  return {
    agentId: Number(id),
    clients,
    dealCount: Number(count),
    summaryValue: summaryValue.toString(),
    summaryValueDecimals: Number(summaryValueDecimals),
    perClient,
  };
}
