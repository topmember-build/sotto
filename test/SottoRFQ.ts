import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { encryptValues } from '@fhevm/sdk/actions/encrypt';
import { network } from 'hardhat';
import { parseEventLogs, zeroAddress } from 'viem';

// Prices are denominated in whole USDC units in these tests so the scoring maths is
// readable at a glance: score = wPrice * price + wSpeed * deliveryDays.
// The unit scale is a UI concern; the contract only knows euint64.
const NO_WINNER = 255;
const DEADLINE = 3600n;
const MAX_UINT48 = 2n ** 48n - 1n;
const HCU_TX_LIMIT = 20_000_000;
const HCU_DEPTH_LIMIT = 5_000_000;

void describe('SottoRFQ', async function () {
  const connection = await network.create();
  const { fhevm, viem } = connection;
  const publicClient = await viem.getPublicClient();
  const [owner, buyer, sellerA, sellerB, sellerC, sellerD, sellerE, sellerF, sellerG, stranger] =
    await viem.getWalletClients();
  const testClient = await viem.getTestClient();

  // ── helpers ──────────────────────────────────────────────────────────────

  async function deploy() {
    const token = await viem.deployContract('MockConfidentialUSD');
    return viem.deployContract('SottoRFQ', [token.address]);
  }

  async function encryptFor(
    wallet: typeof owner,
    contractAddress: `0x${string}`,
    values: readonly { type: 'euint64'; value: bigint }[],
  ) {
    const { encryptedValues, inputProof } = await encryptValues(fhevm.client, {
      values: values.map((v) => ({ type: v.type, value: v.value })),
      contractAddress,
      userAddress: wallet.account.address,
    });
    return { handles: encryptedValues as readonly `0x${string}`[], inputProof: inputProof as `0x${string}` };
  }

  async function send(
    wallet: typeof owner,
    contract: { address: `0x${string}`; abi: readonly unknown[] },
    functionName: string,
    args: readonly unknown[],
  ) {
    const hash = await wallet.writeContract({
      address: contract.address,
      abi: contract.abi as never,
      functionName,
      args,
      account: wallet.account,
      chain: wallet.chain,
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error(`${functionName} reverted`);
    return receipt;
  }

  async function nextDeadline() {
    const block = await publicClient.getBlock();
    return block.timestamp + DEADLINE;
  }

  async function travelPastDeadline() {
    await testClient.increaseTime({ seconds: Number(DEADLINE) + 5 });
    await testClient.mine({ blocks: 1 });
  }

  async function createRfq(
    contract: Awaited<ReturnType<typeof deploy>>,
    signer: typeof owner,
    budget: bigint,
    wPrice: bigint,
    wSpeed: bigint,
  ) {
    const deadline = await nextDeadline();

    // Fund the buyer with test cUSDCMock and approve the escrow as ERC-7984 operator.
    const token = await viem.getContractAt('MockConfidentialUSD', await contract.read.token());
    const escrowAddress = await contract.read.escrow();
    await send(owner, token, 'mint', [signer.account.address, 100_000n]);
    await send(signer, token, 'setOperator', [escrowAddress, MAX_UINT48]);

    const enc = await encryptFor(signer, contract.address, [
      { type: 'euint64', value: budget },
      { type: 'euint64', value: wPrice },
      { type: 'euint64', value: wSpeed },
    ]);
    const receipt = await send(signer, contract, 'createRfq', [
      enc.handles[0],
      enc.handles[1],
      enc.handles[2],
      enc.inputProof,
      deadline,
    ]);
    const id = (await contract.read.rfqCount()) - 1n;

    // Open the RFQ: relay the KMS proof for the escrow's funding bit (permissionless).
    const created = await contract.read.getRfq([id]);
    const pub = await fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: created.fundingOkHandle });
    if (!pub.clearValue) throw new Error('expected the buyer to be solvent, so the funding bit should attest true');
    const fundingReceipt = await send(owner, contract, 'attestFunding', [
      id,
      pub.checkSignaturesArgs.handlesList,
      pub.checkSignaturesArgs.abiEncodedCleartexts,
      pub.checkSignaturesArgs.decryptionProof,
    ]);

    return { id, deadline, receipt, fundingReceipt };
  }

  async function bid(
    contract: Awaited<ReturnType<typeof deploy>>,
    signer: typeof owner,
    id: bigint,
    price: bigint,
    days: bigint,
  ) {
    const enc = await encryptFor(signer, contract.address, [
      { type: 'euint64', value: price },
      { type: 'euint64', value: days },
    ]);
    return send(signer, contract, 'submitBid', [id, enc.handles[0], enc.handles[1], enc.inputProof]);
  }

  /** close() → public-decrypt the winner index → finalizeReveal() with the KMS proof. */
  async function closeAndReveal(contract: Awaited<ReturnType<typeof deploy>>, id: bigint) {
    const closeReceipt = await send(owner, contract, 'close', [id]);
    const view = await contract.read.getRfq([id]);
    const pub = await fhevm.helpers.decryptPublicUint8WithSignatures({ euint8: view.winnerIdxHandle });
    const revealReceipt = await send(owner, contract, 'finalizeReveal', [
      id,
      pub.checkSignaturesArgs.handlesList,
      pub.checkSignaturesArgs.abiEncodedCleartexts,
      pub.checkSignaturesArgs.decryptionProof,
    ]);
    return { closeReceipt, revealReceipt, publicWinnerIndex: pub.clearValue };
  }

  // ── creation ─────────────────────────────────────────────────────────────

  void it('creates a funded RFQ where only the buyer and the escrow can touch the budget ciphertext', async function () {
    const contract = await deploy();
    const { id } = await createRfq(contract, buyer, 45_000n, 60n, 40n);

    const view = await contract.read.getRfq([id]);
    assert.equal(view.buyer.toLowerCase(), buyer.account.address.toLowerCase());
    assert.equal(view.bidCount, 0);
    assert.equal(view.closed, false);
    assert.equal(view.revealed, false);
    assert.equal(view.funding, 1, 'the KMS-attested funding bit opened the RFQ');

    assert.equal(await contract.read.isBudgetReadable([id, buyer.account.address]), true);
    assert.equal(await contract.read.isBudgetReadable([id, await contract.read.escrow()]), true);
    assert.equal(await contract.read.isBudgetReadable([id, owner.account.address]), false);
    assert.equal(await contract.read.isBudgetReadable([id, stranger.account.address]), false);

    // The buyer can read back exactly what they encrypted.
    const decrypted = await fhevm.helpers.decryptUint64({
      euint64: view.budgetHandle,
      contractAddress: contract.address,
      userAddress: buyer.account.address,
    });
    assert.equal(decrypted, 45_000n);
  });

  void it('rejects an RFQ whose deadline is already in the past', async function () {
    const contract = await deploy();
    const block = await publicClient.getBlock();
    const enc = await encryptFor(buyer, contract.address, [
      { type: 'euint64', value: 1_000n },
      { type: 'euint64', value: 60n },
      { type: 'euint64', value: 40n },
    ]);
    await assert.rejects(
      send(buyer, contract, 'createRfq', [
        enc.handles[0],
        enc.handles[1],
        enc.handles[2],
        enc.inputProof,
        block.timestamp,
      ]),
    );
  });

  // ── the full auction ─────────────────────────────────────────────────────

  void it('awards the lowest weighted score and reveals only the winning index', async function () {
    const contract = await deploy();
    const { id } = await createRfq(contract, buyer, 45_000n, 60n, 40n);

    // Scores: A 60*42000+40*20 = 2,520,800 · B 60*44000+40*5 = 2,640,200 · C 60*40000+40*30 = 2,401,200
    await bid(contract, sellerA, id, 42_000n, 20n);
    await bid(contract, sellerB, id, 44_000n, 5n);
    await bid(contract, sellerC, id, 40_000n, 30n);

    const beforeClose = await contract.read.getRfq([id]);
    assert.equal(beforeClose.bidCount, 3);

    await travelPastDeadline();

    const { closeReceipt, publicWinnerIndex, revealReceipt } = await closeAndReveal(contract, id);
    assert.equal(publicWinnerIndex, 2, 'seller C (index 2) has the lowest weighted score');

    const closedEvent = parseEventLogs({ abi: contract.abi, logs: closeReceipt.logs, eventName: 'RfqClosed' })[0];
    assert.ok(closedEvent, 'RfqClosed emitted');
    const announcedHandle = (closedEvent.args as { winnerIdxHandle: string }).winnerIdxHandle;

    const after = await contract.read.getRfq([id]);
    assert.notEqual(announcedHandle, `0x${'0'.repeat(64)}`, 'the announced handle is the encrypted winner index');
    assert.equal(
      announcedHandle.toLowerCase(),
      after.winnerIdxHandle.toLowerCase(),
      'the only publicly decryptable handle is the winner index',
    );
    assert.equal(after.closed, true);
    assert.equal(after.revealed, true);
    assert.equal(after.winnerIndex, 2);
    assert.equal(after.winner.toLowerCase(), sellerC.account.address.toLowerCase());

    const revealedEvent = parseEventLogs({ abi: contract.abi, logs: revealReceipt.logs, eventName: 'RfqRevealed' })[0];
    assert.ok(revealedEvent, 'RfqRevealed emitted');
    assert.equal(
      (revealedEvent.args as { winner: string; winnerIndex: number }).winner.toLowerCase(),
      sellerC.account.address.toLowerCase(),
    );
    assert.equal((revealedEvent.args as { winnerIndex: number }).winnerIndex, 2);
  });

  void it('records every seller as the only other reader of their own bid', async function () {
    const contract = await deploy();
    const { id } = await createRfq(contract, buyer, 45_000n, 60n, 40n);
    await bid(contract, sellerA, id, 42_000n, 20n);
    await bid(contract, sellerB, id, 44_000n, 5n);

    assert.equal(await contract.read.isPriceReadable([id, 0, sellerA.account.address]), true);
    assert.equal(await contract.read.isPriceReadable([id, 0, sellerB.account.address]), false);
    assert.equal(await contract.read.isPriceReadable([id, 0, buyer.account.address]), false);
    assert.equal(await contract.read.isPriceReadable([id, 0, owner.account.address]), false);
    assert.equal(await contract.read.isPriceReadable([id, 1, stranger.account.address]), false);

    const ownBid = await fhevm.helpers.decryptUint64({
      euint64: await contract.read.getBid([id, 0]).then((b) => b[1]),
      contractAddress: contract.address,
      userAddress: sellerA.account.address,
    });
    assert.equal(ownBid, 42_000n);
  });

  // ── the budget gate ──────────────────────────────────────────────────────

  void it('an over-budget bid cannot win, even with the best score', async function () {
    const contract = await deploy();
    const { id } = await createRfq(contract, buyer, 30_000n, 60n, 40n);

    // sellerA is cheapest on score but 31,000 > 30,000 budget → ineligible.
    await bid(contract, sellerA, id, 31_000n, 1n);
    await bid(contract, sellerB, id, 29_000n, 30n);
    await travelPastDeadline();

    const { publicWinnerIndex } = await closeAndReveal(contract, id);
    assert.equal(publicWinnerIndex, 1);

    const after = await contract.read.getRfq([id]);
    assert.equal(after.winner.toLowerCase(), sellerB.account.address.toLowerCase());
  });

  void it('reveals NO_WINNER and a zero address when no bid is within budget', async function () {
    const contract = await deploy();
    const { id } = await createRfq(contract, buyer, 10_000n, 60n, 40n);
    await bid(contract, sellerA, id, 10_001n, 1n);
    await bid(contract, sellerB, id, 12_000n, 1n);
    await travelPastDeadline();

    const { publicWinnerIndex } = await closeAndReveal(contract, id);
    assert.equal(publicWinnerIndex, NO_WINNER);

    const after = await contract.read.getRfq([id]);
    assert.equal(after.winner, zeroAddress);
    assert.equal(after.winnerIndex, NO_WINNER);
    assert.equal(await contract.read.winnerPriceHandle([id]), `0x${'0'.repeat(64)}`);
  });

  // ── blindness: the claim the whole product rests on ──────────────────────

  void it('after reveal, the winning amount is readable by buyer and winner only, never by the owner, a loser, or a stranger', async function () {
    const contract = await deploy();
    const { id } = await createRfq(contract, buyer, 45_000n, 60n, 40n);
    await bid(contract, sellerA, id, 42_000n, 20n);
    await bid(contract, sellerB, id, 44_000n, 5n);
    await bid(contract, sellerC, id, 40_000n, 30n);
    await travelPastDeadline();

    const { publicWinnerIndex } = await closeAndReveal(contract, id);
    assert.equal(publicWinnerIndex, 2);

    const winningHandle = await contract.read.winnerPriceHandle([id]);
    assert.notEqual(winningHandle, `0x${'0'.repeat(64)}`);

    // ACL truth, readable on-chain.
    assert.equal(await contract.read.isPriceReadable([id, 2, buyer.account.address]), true);
    assert.equal(await contract.read.isPriceReadable([id, 2, sellerC.account.address]), true);
    assert.equal(await contract.read.isPriceReadable([id, 2, owner.account.address]), false);
    assert.equal(await contract.read.isPriceReadable([id, 2, sellerA.account.address]), false);
    assert.equal(await contract.read.isPriceReadable([id, 2, stranger.account.address]), false);

    // Losing bids stay private from the buyer, the owner and other sellers.
    assert.equal(await contract.read.isPriceReadable([id, 0, buyer.account.address]), false);
    assert.equal(await contract.read.isPriceReadable([id, 0, owner.account.address]), false);
    assert.equal(await contract.read.isPriceReadable([id, 1, buyer.account.address]), false);
    assert.equal(await contract.read.isPriceReadable([id, 1, sellerC.account.address]), false);

    // And the decryption endpoint agrees with the ACL. This is the money test.
    const asBuyer = await fhevm.helpers.decryptUint64({
      euint64: winningHandle,
      contractAddress: contract.address,
      userAddress: buyer.account.address,
    });
    const asWinner = await fhevm.helpers.decryptUint64({
      euint64: winningHandle,
      contractAddress: contract.address,
      userAddress: sellerC.account.address,
    });
    assert.equal(asBuyer, 40_000n);
    assert.equal(asWinner, 40_000n);

    const losingHandle = (await contract.read.getBid([id, 0]))[1];

    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: winningHandle,
        contractAddress: contract.address,
        userAddress: owner.account.address,
      }),
      'the contract owner and platform operator must not decrypt the winning amount',
    );
    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: winningHandle,
        contractAddress: contract.address,
        userAddress: sellerA.account.address,
      }),
      'a losing seller must not decrypt the winning amount',
    );
    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: winningHandle,
        contractAddress: contract.address,
        userAddress: stranger.account.address,
      }),
      'a stranger must not decrypt the winning amount',
    );
    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: losingHandle,
        contractAddress: contract.address,
        userAddress: buyer.account.address,
      }),
      'the buyer must never decrypt a losing bid',
    );
    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: losingHandle,
        contractAddress: contract.address,
        userAddress: owner.account.address,
      }),
      'the owner must never decrypt any bid',
    );
  });

  // ── guards ───────────────────────────────────────────────────────────────

  void it('enforces the auction rules: no late bids, no buyer bids, no duplicate sellers, cap of 6', async function () {
    const contract = await deploy();
    const { id } = await createRfq(contract, buyer, 45_000n, 60n, 40n);

    await assert.rejects(bid(contract, buyer, id, 1n, 1n), 'buyer cannot bid on their own RFQ');
    await bid(contract, sellerA, id, 40_000n, 10n);
    await assert.rejects(bid(contract, sellerA, id, 39_000n, 5n), 'a seller bids once');

    for (const s of [sellerB, sellerC, sellerD, sellerE, sellerF]) {
      await bid(contract, s, id, 41_000n, 10n);
    }
    const view = await contract.read.getRfq([id]);
    assert.equal(view.bidCount, 6);
    await assert.rejects(bid(contract, sellerG, id, 1n, 1n), 'the 7th bid exceeds MAX_BIDS');

    await travelPastDeadline();
    await assert.rejects(bid(contract, sellerG, id, 1n, 1n), 'no bids after the deadline');
  });

  void it('close() reverts before the deadline, with no bids, and cannot run twice', async function () {
    const contract = await deploy();
    const { id, deadline } = await createRfq(contract, buyer, 45_000n, 60n, 40n);

    await assert.rejects(send(owner, contract, 'finalizeReveal', [id, [], '0x', '0x']), 'cannot reveal before close');
    await assert.rejects(send(owner, contract, 'close', [id]), 'no bids → revert');
    await bid(contract, sellerA, id, 40_000n, 10n);
    await assert.rejects(send(owner, contract, 'close', [id]), 'before deadline → revert');
    assert.ok(deadline > 0n);

    await travelPastDeadline();
    await send(owner, contract, 'close', [id]);
    await assert.rejects(send(owner, contract, 'close', [id]), 'close is one-shot');
  });

  // ── encrypted input ranges: no zero bids, no score wrap ──────────────────

  void it('rejects zero handles and empty input proofs on createRfq and submitBid', async function () {
    const contract = await deploy();
    const token = await viem.getContractAt('MockConfidentialUSD', await contract.read.token());
    const escrowAddress = await contract.read.escrow();
    await send(owner, token, 'mint', [buyer.account.address, 100_000n]);
    await send(buyer, token, 'setOperator', [escrowAddress, MAX_UINT48]);

    const deadline = await nextDeadline();
    const enc = await encryptFor(buyer, contract.address, [
      { type: 'euint64', value: 10_000n },
      { type: 'euint64', value: 60n },
      { type: 'euint64', value: 40n },
    ]);
    const zero = `0x${'0'.repeat(64)}` as const;
    await assert.rejects(
      send(buyer, contract, 'createRfq', [zero, enc.handles[1], enc.handles[2], enc.inputProof, deadline]),
      'a zero handle must not act as a free plaintext zero',
    );
    await assert.rejects(
      send(buyer, contract, 'createRfq', [enc.handles[0], enc.handles[1], enc.handles[2], '0x', deadline]),
      'an empty input proof is rejected',
    );

    const { id } = await createRfq(contract, buyer, 10_000n, 60n, 40n);
    const bidEnc = await encryptFor(sellerA, contract.address, [
      { type: 'euint64', value: 9_000n },
      { type: 'euint64', value: 10n },
    ]);
    await assert.rejects(
      send(sellerA, contract, 'submitBid', [id, zero, bidEnc.handles[1], bidEnc.inputProof]),
      'a zero bid handle is rejected',
    );
    await assert.rejects(
      send(sellerA, contract, 'submitBid', [id, bidEnc.handles[0], bidEnc.handles[1], '0x']),
      'an empty bid proof is rejected',
    );
  });

  void it('a zero-price bid and a delivery-time overflow bid can never win', async function () {
    const contract = await deploy();
    const { id } = await createRfq(contract, buyer, 50_000n, 60n, 40n);

    // Zero bid: score 0 if it were eligible.
    await bid(contract, sellerA, id, 0n, 0n);
    // Honest bid: 60*40000 + 40*30 = 2,401,200.
    await bid(contract, sellerB, id, 40_000n, 30n);
    // Overflow bid: 60*45000 + 40*(2^61 - 67,500) == 0 (mod 2^64) if the euint64 sum wrapped.
    const wrapDays = (1n << 61n) - 67_500n;
    assert.equal((60n * 45_000n + 40n * wrapDays) % (1n << 64n), 0n, 'sanity: the raw sum would wrap to 0');
    await bid(contract, sellerC, id, 45_000n, wrapDays);

    await travelPastDeadline();
    const { publicWinnerIndex } = await closeAndReveal(contract, id);
    assert.equal(publicWinnerIndex, 1, 'only the honest, in-range bid is eligible');
  });

  void it('an RFQ whose only bid is zero resolves to NO_WINNER', async function () {
    const contract = await deploy();
    const { id } = await createRfq(contract, buyer, 50_000n, 60n, 40n);
    await bid(contract, sellerA, id, 0n, 0n);
    await travelPastDeadline();
    const { publicWinnerIndex } = await closeAndReveal(contract, id);
    assert.equal(publicWinnerIndex, NO_WINNER);
  });

  void it('weights above MAX_WEIGHT make every bid ineligible and resolve to NO_WINNER', async function () {
    const contract = await deploy();
    const { id } = await createRfq(contract, buyer, 50_000n, 10_001n, 40n);
    await bid(contract, sellerA, id, 40_000n, 30n);
    await travelPastDeadline();
    const { publicWinnerIndex } = await closeAndReveal(contract, id);
    assert.equal(publicWinnerIndex, NO_WINNER);
  });

  void it('finalizeReveal rejects a forged proof, a wrong handle, and a replay', async function () {
    const contract = await deploy();
    const { id } = await createRfq(contract, buyer, 45_000n, 60n, 40n);
    await bid(contract, sellerA, id, 42_000n, 20n);
    await bid(contract, sellerB, id, 44_000n, 5n);
    await travelPastDeadline();

    const closeReceipt = await send(owner, contract, 'close', [id]);
    const view = await contract.read.getRfq([id]);
    const pub = await fhevm.helpers.decryptPublicUint8WithSignatures({ euint8: view.winnerIdxHandle });
    assert.equal(pub.clearValue, 0);

    // wrong handle list
    await assert.rejects(
      send(owner, contract, 'finalizeReveal', [
        id,
        [`0x${'1'.repeat(64)}`],
        pub.checkSignaturesArgs.abiEncodedCleartexts,
        pub.checkSignaturesArgs.decryptionProof,
      ]),
    );

    // tampered cleartext (flip the winner from 0 to 1) with the original proof
    const forgedCleartext = `0x${'00'.repeat(31)}01` as `0x${string}`;
    await assert.rejects(
      send(owner, contract, 'finalizeReveal', [
        id,
        pub.checkSignaturesArgs.handlesList,
        forgedCleartext,
        pub.checkSignaturesArgs.decryptionProof,
      ]),
    );

    // honest reveal succeeds once…
    const ok = await send(owner, contract, 'finalizeReveal', [
      id,
      pub.checkSignaturesArgs.handlesList,
      pub.checkSignaturesArgs.abiEncodedCleartexts,
      pub.checkSignaturesArgs.decryptionProof,
    ]);
    const ev = parseEventLogs({ abi: contract.abi, logs: ok.logs, eventName: 'RfqRevealed' })[0];
    assert.ok(ev, 'revealed once');

    // …and the same proof cannot be replayed.
    await assert.rejects(
      send(owner, contract, 'finalizeReveal', [
        id,
        pub.checkSignaturesArgs.handlesList,
        pub.checkSignaturesArgs.abiEncodedCleartexts,
        pub.checkSignaturesArgs.decryptionProof,
      ]),
    );

    assert.ok(closeReceipt.transactionHash);
  });

  // ── Gate B: the HCU budget ───────────────────────────────────────────────

  void it('GATE B: close() with 6 bids stays under the 20M HCU transaction limit', async function () {
    const contract = await deploy();
    const { id } = await createRfq(contract, buyer, 50_000n, 60n, 40n);

    // 6 bids, distinct scores; the last one is the winner.
    const bids: [typeof sellerA, bigint, bigint][] = [
      [sellerA, 48_000n, 20n],
      [sellerB, 46_000n, 25n],
      [sellerC, 44_000n, 30n],
      [sellerD, 42_000n, 35n],
      [sellerE, 41_000n, 12n],
      [sellerF, 45_000n, 3n],
    ];
    for (const [signer, price, days] of bids) await bid(contract, signer, id, price, days);
    await travelPastDeadline();

    const { closeReceipt, publicWinnerIndex } = await closeAndReveal(contract, id);
    const hcu = await fhevm.computeTransactionHCU(closeReceipt.transactionHash);

    console.log(
      `  [HCU] close() with 6 bids → globalHCU=${hcu.globalHCU.toLocaleString()}  maxDepth=${hcu.maxHCUDepth.toLocaleString()}  (tx limit ${HCU_TX_LIMIT.toLocaleString()}, depth limit ${HCU_DEPTH_LIMIT.toLocaleString()})`,
    );

    const scores = bids.map(([, price, days], i) => ({ i, score: 60n * price + 40n * days }));
    const expected = scores.reduce((best, cur) => (cur.score < best.score ? cur : best)).i;
    assert.equal(publicWinnerIndex, expected, 'winner matches the cleartext argmin');
    assert.equal(expected, 4, 'sanity: seller E (41,000 × 12 days) is the cheapest weighted bid');

    assert.ok(
      hcu.globalHCU < HCU_TX_LIMIT,
      `globalHCU ${hcu.globalHCU.toLocaleString()} must stay under the ${HCU_TX_LIMIT.toLocaleString()} per-tx limit`,
    );
    assert.ok(
      hcu.maxHCUDepth < HCU_DEPTH_LIMIT,
      `depth ${hcu.maxHCUDepth.toLocaleString()} must stay under the ${HCU_DEPTH_LIMIT.toLocaleString()} limit`,
    );
  });
});
