import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { encryptValues } from '@fhevm/sdk/actions/encrypt';
import { network } from 'hardhat';
import { parseEventLogs, zeroAddress, zeroHash } from 'viem';

// Prices are whole USDC units in tests, as in SottoRFQ.ts.
const NO_WINNER = 255;
const DEADLINE = 3600n;
const MAX_UINT48 = 2n ** 48n - 1n;
const HCU_TX_LIMIT = 20_000_000;

// SottoEscrow.DepositState
const DEPOSIT_PENDING = 1;
const DEPOSIT_FUNDED = 2;
const DEPOSIT_UNFUNDED = 3;
const DEPOSIT_SETTLED = 4;

// SottoRFQ.Funding
const FUNDING_PENDING = 0;
const FUNDING_FUNDED = 1;
const FUNDING_UNFUNDED = 2;

void describe('SottoEscrow', async function () {
  const connection = await network.create();
  const { fhevm, viem } = connection;
  const publicClient = await viem.getPublicClient();
  const [owner, buyer, buyer2, sellerA, sellerB, sellerC, stranger, auditor] = await viem.getWalletClients();
  const testClient = await viem.getTestClient();

  // ── helpers ──────────────────────────────────────────────────────────────

  async function deployAll() {
    const token = await viem.deployContract('MockConfidentialUSD');
    const rfq = await viem.deployContract('SottoRFQ', [token.address]);
    const escrow = await viem.getContractAt('SottoEscrow', await rfq.read.escrow());
    return { token, rfq, escrow };
  }

  type Wallet = typeof owner;
  type ContractLike = { address: `0x${string}`; abi: readonly unknown[] };

  async function send(wallet: Wallet, contract: ContractLike, functionName: string, args: readonly unknown[]) {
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

  async function encryptFor(
    wallet: Wallet,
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

  async function mint(
    token: Awaited<ReturnType<typeof viem.deployContract<'MockConfidentialUSD'>>>,
    to: Wallet,
    amount: bigint,
  ) {
    return send(owner, token, 'mint', [to.account.address, amount]);
  }

  /** Decrypt a holder's own confidential balance (the holder is ACL-allowed on their balance handle). */
  async function balanceOf(
    token: Awaited<ReturnType<typeof viem.deployContract<'MockConfidentialUSD'>>>,
    holder: Wallet,
  ) {
    const handle = await token.read.confidentialBalanceOf([holder.account.address]);
    if (handle === zeroHash) return 0n;
    return fhevm.helpers.decryptUint64({
      euint64: handle,
      contractAddress: token.address,
      userAddress: holder.account.address,
    });
  }

  /**
   * The escrow contract itself is the only ACL reader of its balance handle. The mock
   * token has a test-only `exposeBalance` that lends ACL to an observer wallet, because
   * the mock user-decrypt helper can only sign for wallet accounts (not contracts).
   */
  async function escrowBalance(
    token: Awaited<ReturnType<typeof viem.deployContract<'MockConfidentialUSD'>>>,
    escrowAddress: `0x${string}`,
  ) {
    const handle = await token.read.confidentialBalanceOf([escrowAddress]);
    if (handle === zeroHash) return 0n;
    await send(owner, token, 'exposeBalance', [escrowAddress, auditor.account.address]);
    return fhevm.helpers.decryptUint64({
      euint64: handle,
      contractAddress: token.address,
      userAddress: auditor.account.address,
    });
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
    rfq: Awaited<ReturnType<typeof deployAll>>['rfq'],
    signer: Wallet,
    budget: bigint,
    wPrice: bigint,
    wSpeed: bigint,
  ) {
    const deadline = await nextDeadline();
    const enc = await encryptFor(signer, rfq.address, [
      { type: 'euint64', value: budget },
      { type: 'euint64', value: wPrice },
      { type: 'euint64', value: wSpeed },
    ]);
    const receipt = await send(signer, rfq, 'createRfq', [
      enc.handles[0],
      enc.handles[1],
      enc.handles[2],
      enc.inputProof,
      deadline,
    ]);
    const id = (await rfq.read.rfqCount()) - 1n;
    return { id, deadline, receipt };
  }

  async function attestFunding(rfq: Awaited<ReturnType<typeof deployAll>>['rfq'], id: bigint, caller: Wallet = owner) {
    const view = await rfq.read.getRfq([id]);
    const pub = await fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: view.fundingOkHandle });
    const receipt = await send(caller, rfq, 'attestFunding', [
      id,
      pub.checkSignaturesArgs.handlesList,
      pub.checkSignaturesArgs.abiEncodedCleartexts,
      pub.checkSignaturesArgs.decryptionProof,
    ]);
    return { ok: pub.clearValue, receipt, pub };
  }

  async function bid(
    rfq: Awaited<ReturnType<typeof deployAll>>['rfq'],
    signer: Wallet,
    id: bigint,
    price: bigint,
    days: bigint,
  ) {
    const enc = await encryptFor(signer, rfq.address, [
      { type: 'euint64', value: price },
      { type: 'euint64', value: days },
    ]);
    return send(signer, rfq, 'submitBid', [id, enc.handles[0], enc.handles[1], enc.inputProof]);
  }

  /** close() → public-decrypt the winner index → finalizeReveal() (which also settles the escrow). */
  async function closeAndReveal(rfq: Awaited<ReturnType<typeof deployAll>>['rfq'], id: bigint) {
    const closeReceipt = await send(owner, rfq, 'close', [id]);
    const view = await rfq.read.getRfq([id]);
    const pub = await fhevm.helpers.decryptPublicUint8WithSignatures({ euint8: view.winnerIdxHandle });
    const proofArgs = [
      pub.checkSignaturesArgs.handlesList,
      pub.checkSignaturesArgs.abiEncodedCleartexts,
      pub.checkSignaturesArgs.decryptionProof,
    ] as const;
    const revealReceipt = await send(owner, rfq, 'finalizeReveal', [id, ...proofArgs]);
    return { closeReceipt, revealReceipt, publicWinnerIndex: pub.clearValue, proofArgs };
  }

  /** Standard setup: buyer holds 100,000 cUSDCMock, approves the escrow as operator, posts a funded RFQ. */
  async function setupFunded(budget = 45_000n, wPrice = 60n, wSpeed = 40n) {
    const { token, rfq, escrow } = await deployAll();
    await mint(token, buyer, 100_000n);
    await send(buyer, token, 'setOperator', [escrow.address, MAX_UINT48]);
    const { id, deadline } = await createRfq(rfq, buyer, budget, wPrice, wSpeed);
    const { ok, receipt: fundingReceipt } = await attestFunding(rfq, id);
    assert.equal(ok, true, 'the buyer is solvent, so the funding bit must attest true');
    return { token, rfq, escrow, id, deadline, fundingReceipt };
  }

  // ── funding ──────────────────────────────────────────────────────────────

  void it('createRfq escrows the exact budget ciphertext and publishes only a funding bit', async function () {
    const { token, rfq, escrow } = await deployAll();
    await mint(token, buyer, 100_000n);
    await send(buyer, token, 'setOperator', [escrow.address, MAX_UINT48]);

    const { id } = await createRfq(rfq, buyer, 45_000n, 60n, 40n);

    assert.equal((await rfq.read.escrow()).toLowerCase(), escrow.address.toLowerCase());
    assert.equal((await rfq.read.token()).toLowerCase(), token.address.toLowerCase());
    assert.equal((await escrow.read.rfq()).toLowerCase(), rfq.address.toLowerCase());
    assert.equal(await token.read.isOperator([buyer.account.address, escrow.address]), true);

    const view = await rfq.read.getRfq([id]);
    assert.equal(view.funding, FUNDING_PENDING);
    assert.notEqual(view.fundingOkHandle, zeroHash, 'the escrow published an encrypted funding bit');

    const [depBuyer, depAmount, depFunding, depState] = await escrow.read.getDeposit([id]);
    assert.equal(depBuyer.toLowerCase(), buyer.account.address.toLowerCase());
    assert.equal(
      depAmount.toLowerCase(),
      view.budgetHandle.toLowerCase(),
      'escrow holds the very ciphertext the auction compares against',
    );
    assert.equal(depFunding.toLowerCase(), view.fundingOkHandle.toLowerCase());
    assert.equal(depState, DEPOSIT_PENDING);

    // The budget moved: buyer 100,000 − 45,000 = 55,000; escrow holds 45,000.
    assert.equal(await balanceOf(token, buyer), 55_000n);
    assert.equal(await escrowBalance(token, escrow.address), 45_000n);

    // The escrow's balance ciphertext is readable by the escrow contract only.
    const escrowBalHandle = await token.read.confidentialBalanceOf([escrow.address]);
    for (const outsider of [owner, buyer, stranger]) {
      await assert.rejects(
        fhevm.helpers.decryptUint64({
          euint64: escrowBalHandle,
          contractAddress: token.address,
          userAddress: outsider.account.address,
        }),
        'nobody outside the escrow can read the escrowed budget',
      );
    }

    // Only the buyer and the escrow are ACL-allowed on the budget ciphertext.
    assert.equal(await rfq.read.isBudgetReadable([id, buyer.account.address]), true);
    assert.equal(await rfq.read.isBudgetReadable([id, escrow.address]), true);
    assert.equal(await rfq.read.isBudgetReadable([id, owner.account.address]), false);
    assert.equal(await rfq.read.isBudgetReadable([id, stranger.account.address]), false);
  });

  void it('createRfq reverts unless the escrow is an unexpired ERC-7984 operator for the buyer', async function () {
    const { token, rfq } = await deployAll();
    await mint(token, buyer, 100_000n);

    // no operator approval at all
    await assert.rejects(
      createRfq(rfq, buyer, 45_000n, 60n, 40n),
      'escrow not approved → token reverts UnauthorizedSpender',
    );
    assert.equal(await rfq.read.rfqCount(), 0n, 'nothing was created');

    // an approval that has already expired is not enough either
    const escrowAddress = await rfq.read.escrow();
    await send(buyer, token, 'setOperator', [escrowAddress, 1n]);
    await assert.rejects(createRfq(rfq, buyer, 45_000n, 60n, 40n), 'expired operator approval → revert');
  });

  void it('attestFunding is permissionless: the KMS-attested bit opens the RFQ for bids', async function () {
    const { token, rfq, escrow } = await deployAll();
    await mint(token, buyer, 100_000n);
    await send(buyer, token, 'setOperator', [escrow.address, MAX_UINT48]);
    const { id } = await createRfq(rfq, buyer, 45_000n, 60n, 40n);

    // Before attestation no bid is accepted, even though the money is already escrowed.
    await assert.rejects(bid(rfq, sellerA, id, 40_000n, 10n), 'bidding is closed until funding is attested');
    assert.equal(await escrowBalance(token, escrow.address), 45_000n);

    // A stranger (not the buyer, not the owner) relays the KMS proof.
    const { ok, receipt } = await attestFunding(rfq, id, stranger);
    assert.equal(ok, true);
    assert.ok(parseEventLogs({ abi: rfq.abi, logs: receipt.logs, eventName: 'RfqFunded' })[0], 'RfqFunded emitted');
    assert.ok(
      parseEventLogs({ abi: escrow.abi, logs: receipt.logs, eventName: 'FundingResolved' })[0],
      'escrow recorded the attestation',
    );

    const view = await rfq.read.getRfq([id]);
    assert.equal(view.funding, FUNDING_FUNDED);
    assert.equal((await escrow.read.getDeposit([id]))[3], DEPOSIT_FUNDED);

    // The proof cannot be replayed.
    await assert.rejects(attestFunding(rfq, id, owner), 'funding is resolved once');

    // Now the RFQ is open.
    await bid(rfq, sellerA, id, 40_000n, 10n);
    assert.equal((await rfq.read.getRfq([id])).bidCount, 1);
  });

  void it('an underfunded buyer is proven unfunded: no bids, no close, and other buyers’ escrow funds stay untouchable', async function () {
    const { token, rfq, escrow } = await deployAll();

    // A solvent buyer (buyer2) funds one real RFQ: the escrow now holds 50,000 of someone else's money.
    await mint(token, buyer2, 50_000n);
    await send(buyer2, token, 'setOperator', [escrow.address, MAX_UINT48]);
    const funded = await createRfq(rfq, buyer2, 50_000n, 60n, 40n);
    assert.equal((await attestFunding(rfq, funded.id)).ok, true);
    assert.equal(await escrowBalance(token, escrow.address), 50_000n);

    // buyer holds 0 cUSDCMock but creates an RFQ with a 45,000 budget.
    await send(buyer, token, 'setOperator', [escrow.address, MAX_UINT48]);
    const { id } = await createRfq(rfq, buyer, 45_000n, 60n, 40n);

    // The transfer moved 0, so the funding bit decrypts to false.
    const { ok, receipt } = await attestFunding(rfq, id, owner);
    assert.equal(ok, false);
    assert.ok(parseEventLogs({ abi: rfq.abi, logs: receipt.logs, eventName: 'RfqUnfunded' })[0], 'RfqUnfunded emitted');
    assert.equal(parseEventLogs({ abi: rfq.abi, logs: receipt.logs, eventName: 'RfqFunded' }).length, 0);

    const view = await rfq.read.getRfq([id]);
    assert.equal(view.funding, FUNDING_UNFUNDED);
    assert.equal((await escrow.read.getDeposit([id]))[3], DEPOSIT_UNFUNDED);

    // The unfunded RFQ is dead: it never opens, closes, settles or refunds.
    await assert.rejects(bid(rfq, sellerA, id, 40_000n, 10n), 'no bids on an unfunded RFQ');
    await travelPastDeadline();
    await assert.rejects(send(owner, rfq, 'close', [id]), 'no close on an unfunded RFQ');
    await assert.rejects(send(buyer, rfq, 'reclaimEmpty', [id]), 'nothing to reclaim: no deposit was recorded');
    await assert.rejects(attestFunding(rfq, id, owner), 'the attestation cannot be replayed');

    // Crucially: the failed RFQ never touched the escrow's balance.
    assert.equal(await escrowBalance(token, escrow.address), 50_000n, 'buyer2’s escrowed funds are untouched');
  });

  void it('attestFunding rejects a forged bit and a wrong handle, then accepts the honest KMS proof', async function () {
    const { token, rfq, escrow } = await deployAll();
    await send(buyer, token, 'setOperator', [escrow.address, MAX_UINT48]);
    const { id } = await createRfq(rfq, buyer, 10_000n, 60n, 40n); // buyer has 0 cUSDCMock → honest bit is false

    const view = await rfq.read.getRfq([id]);
    const pub = await fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: view.fundingOkHandle });
    assert.equal(pub.clearValue, false);

    // Claim "funded" using the real proof for false: the KMS signature check rejects it.
    const forgedTrue = `0x${'00'.repeat(31)}01` as `0x${string}`;
    await assert.rejects(
      send(stranger, rfq, 'attestFunding', [
        id,
        pub.checkSignaturesArgs.handlesList,
        forgedTrue,
        pub.checkSignaturesArgs.decryptionProof,
      ]),
      'a tampered cleartext cannot open an unfunded RFQ',
    );

    // Wrong handle.
    await assert.rejects(
      send(stranger, rfq, 'attestFunding', [
        id,
        [`0x${'1'.repeat(64)}`],
        pub.checkSignaturesArgs.abiEncodedCleartexts,
        pub.checkSignaturesArgs.decryptionProof,
      ]),
      'the handle must be the escrow’s funding bit',
    );

    // Still pending after both attempts.
    assert.equal((await rfq.read.getRfq([id])).funding, FUNDING_PENDING);
    assert.equal((await escrow.read.getDeposit([id]))[3], DEPOSIT_PENDING);

    // The honest false proof resolves the RFQ as unfunded.
    await attestFunding(rfq, id, stranger);
    assert.equal((await rfq.read.getRfq([id])).funding, FUNDING_UNFUNDED);
  });

  // ── settlement ───────────────────────────────────────────────────────────

  void it('settles atomically on reveal: winner paid the winning price, buyer refunded the encrypted change', async function () {
    const { token, rfq, escrow, id } = await setupFunded(45_000n, 60n, 40n);

    // Scores: A 2,520,800 · B 2,640,200 · C 2,401,200 → C wins at 40,000.
    await bid(rfq, sellerA, id, 42_000n, 20n);
    await bid(rfq, sellerB, id, 44_000n, 5n);
    await bid(rfq, sellerC, id, 40_000n, 30n);
    await travelPastDeadline();

    const { revealReceipt, publicWinnerIndex, proofArgs } = await closeAndReveal(rfq, id);
    assert.equal(publicWinnerIndex, 2);

    const view = await rfq.read.getRfq([id]);
    assert.equal(view.winnerIndex, 2);
    assert.equal(view.winner.toLowerCase(), sellerC.account.address.toLowerCase());

    // The escrow settled inside the reveal transaction.
    const paidEv = parseEventLogs({ abi: escrow.abi, logs: revealReceipt.logs, eventName: 'WinnerPaid' })[0];
    assert.ok(paidEv, 'escrow emitted WinnerPaid');
    assert.equal((paidEv.args as { winner: string }).winner.toLowerCase(), sellerC.account.address.toLowerCase());
    assert.equal(parseEventLogs({ abi: escrow.abi, logs: revealReceipt.logs, eventName: 'BuyerRefunded' }).length, 0);
    assert.equal((await escrow.read.getDeposit([id]))[3], DEPOSIT_SETTLED);

    // Money moved, in ciphertext: winner 40,000 · buyer 100,000 − 45,000 + 5,000 change = 60,000 · escrow 0.
    assert.equal(await balanceOf(token, sellerC), 40_000n, 'winner received the winning price');
    assert.equal(await balanceOf(token, buyer), 60_000n, 'buyer received the 5,000 encrypted change');
    assert.equal(await escrowBalance(token, escrow.address), 0n, 'escrow is empty after settlement');
    assert.equal(
      await token.read.confidentialBalanceOf([sellerA.account.address]),
      zeroHash,
      'a losing seller has no ciphertext balance at all',
    );
    assert.equal(
      await token.read.confidentialBalanceOf([sellerB.account.address]),
      zeroHash,
      'a losing seller has no ciphertext balance at all',
    );

    // New balances are readable only by their holder.
    const winnerBalHandle = await token.read.confidentialBalanceOf([sellerC.account.address]);
    const buyerBalHandle = await token.read.confidentialBalanceOf([buyer.account.address]);
    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: winnerBalHandle,
        contractAddress: token.address,
        userAddress: owner.account.address,
      }),
      'owner cannot read the winner’s balance',
    );
    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: winnerBalHandle,
        contractAddress: token.address,
        userAddress: sellerA.account.address,
      }),
      'a losing seller cannot read the winner’s balance',
    );
    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: winnerBalHandle,
        contractAddress: token.address,
        userAddress: buyer.account.address,
      }),
      'the buyer cannot read the winner’s balance',
    );
    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: buyerBalHandle,
        contractAddress: token.address,
        userAddress: owner.account.address,
      }),
      'owner cannot read the buyer’s balance',
    );
    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: buyerBalHandle,
        contractAddress: token.address,
        userAddress: sellerC.account.address,
      }),
      'the winner cannot read the buyer’s balance',
    );

    // Blindness is intact after settlement: same ACL as before, plus the escrow (the payer).
    const winningHandle = await rfq.read.winnerPriceHandle([id]);
    const losingHandle = (await rfq.read.getBid([id, 0]))[1];
    assert.equal(await rfq.read.isPriceReadable([id, 2, buyer.account.address]), true);
    assert.equal(await rfq.read.isPriceReadable([id, 2, sellerC.account.address]), true);
    assert.equal(await rfq.read.isPriceReadable([id, 2, escrow.address]), true);
    assert.equal(await rfq.read.isPriceReadable([id, 2, owner.account.address]), false);
    assert.equal(await rfq.read.isPriceReadable([id, 2, sellerA.account.address]), false);
    assert.equal(await rfq.read.isPriceReadable([id, 2, stranger.account.address]), false);
    assert.equal(await rfq.read.isPriceReadable([id, 0, buyer.account.address]), false);
    assert.equal(await rfq.read.isPriceReadable([id, 0, owner.account.address]), false);
    assert.equal(await rfq.read.isPriceReadable([id, 0, sellerC.account.address]), false);

    assert.equal(
      await fhevm.helpers.decryptUint64({
        euint64: winningHandle,
        contractAddress: rfq.address,
        userAddress: buyer.account.address,
      }),
      40_000n,
    );
    assert.equal(
      await fhevm.helpers.decryptUint64({
        euint64: winningHandle,
        contractAddress: rfq.address,
        userAddress: sellerC.account.address,
      }),
      40_000n,
    );
    for (const [label, handle, wallet] of [
      ['owner', winningHandle, owner],
      ['losing seller A', winningHandle, sellerA],
      ['stranger', winningHandle, stranger],
      ['buyer on a losing bid', losingHandle, buyer],
      ['owner on a losing bid', losingHandle, owner],
      ['winning seller on a losing bid', losingHandle, sellerC],
    ] as const) {
      await assert.rejects(
        fhevm.helpers.decryptUint64({
          euint64: handle,
          contractAddress: rfq.address,
          userAddress: wallet.account.address,
        }),
        `${label} must stay blind`,
      );
    }

    // Nobody can move money directly through the escrow, and the reveal cannot be replayed.
    await assert.rejects(
      send(owner, escrow, 'settle', [id, owner.account.address, winningHandle]),
      'only SottoRFQ can call settle',
    );
    await assert.rejects(send(buyer, escrow, 'refund', [id]), 'only SottoRFQ can call refund');
    await assert.rejects(
      send(stranger, escrow, 'deposit', [999n, stranger.account.address, winningHandle]),
      'only SottoRFQ can call deposit',
    );
    await assert.rejects(send(stranger, escrow, 'markFunding', [id, true]), 'only SottoRFQ can mark funding');
    await assert.rejects(send(owner, rfq, 'finalizeReveal', [id, ...proofArgs]), 'settlement is one-shot');
    await assert.rejects(send(owner, rfq, 'reclaimEmpty', [id]), 'a settled RFQ cannot be reclaimed');

    // The reveal + settlement transaction fits the FHEVM HCU budget.
    const hcu = await fhevm.computeTransactionHCU(revealReceipt.transactionHash);
    console.log(
      `  [HCU] finalizeReveal + escrow settlement → globalHCU=${hcu.globalHCU.toLocaleString()}  maxDepth=${hcu.maxHCUDepth.toLocaleString()}  (tx limit ${HCU_TX_LIMIT.toLocaleString()})`,
    );
    assert.ok(
      hcu.globalHCU < HCU_TX_LIMIT,
      `settlement tx HCU ${hcu.globalHCU.toLocaleString()} must stay under ${HCU_TX_LIMIT.toLocaleString()}`,
    );
  });

  void it('no eligible bid: the full budget is refunded to the buyer under encryption', async function () {
    const { token, rfq, escrow, id } = await setupFunded(10_000n, 60n, 40n);

    // Both bids exceed the 10,000 budget → NO_WINNER.
    await bid(rfq, sellerA, id, 10_001n, 1n);
    await bid(rfq, sellerB, id, 12_000n, 1n);
    await travelPastDeadline();

    assert.equal(await escrowBalance(token, escrow.address), 10_000n);
    const { revealReceipt, publicWinnerIndex } = await closeAndReveal(rfq, id);
    assert.equal(publicWinnerIndex, NO_WINNER);

    const view = await rfq.read.getRfq([id]);
    assert.equal(view.winner, zeroAddress);
    assert.equal(view.winnerIndex, NO_WINNER);
    assert.equal(await rfq.read.winnerPriceHandle([id]), zeroHash);
    assert.equal(view.revealed, true);

    const refundEv = parseEventLogs({ abi: escrow.abi, logs: revealReceipt.logs, eventName: 'BuyerRefunded' })[0];
    assert.ok(refundEv, 'escrow emitted BuyerRefunded');
    assert.equal((refundEv.args as { buyer: string }).buyer.toLowerCase(), buyer.account.address.toLowerCase());
    assert.equal(
      parseEventLogs({ abi: escrow.abi, logs: revealReceipt.logs, eventName: 'WinnerPaid' }).length,
      0,
      'nobody was paid',
    );
    assert.equal((await escrow.read.getDeposit([id]))[3], DEPOSIT_SETTLED);

    // Full refund: buyer is back to 100,000; escrow is empty; sellers never got a ciphertext balance.
    assert.equal(await balanceOf(token, buyer), 100_000n, 'buyer got the full 10,000 budget back');
    assert.equal(await escrowBalance(token, escrow.address), 0n);
    assert.equal(await token.read.confidentialBalanceOf([sellerA.account.address]), zeroHash);
    assert.equal(await token.read.confidentialBalanceOf([sellerB.account.address]), zeroHash);
  });

  void it('zero bids: only the buyer can reclaim, only after the deadline, and only once', async function () {
    const { token, rfq, escrow, id } = await setupFunded(45_000n, 60n, 40n);

    // Before the deadline the buyer cannot pull the escrow.
    await assert.rejects(send(buyer, rfq, 'reclaimEmpty', [id]), 'deadline not reached');
    await travelPastDeadline();

    // After the deadline a stranger cannot trigger the buyer's refund.
    await assert.rejects(send(stranger, rfq, 'reclaimEmpty', [id]), 'only the buyer');
    assert.equal(await escrowBalance(token, escrow.address), 45_000n);

    const receipt = await send(buyer, rfq, 'reclaimEmpty', [id]);
    assert.ok(
      parseEventLogs({ abi: escrow.abi, logs: receipt.logs, eventName: 'BuyerRefunded' })[0],
      'escrow emitted BuyerRefunded',
    );
    assert.ok(
      parseEventLogs({ abi: rfq.abi, logs: receipt.logs, eventName: 'RfqRevealed' })[0],
      'RfqRevealed(NO_WINNER) emitted',
    );

    const view = await rfq.read.getRfq([id]);
    assert.equal(view.closed, true);
    assert.equal(view.revealed, true);
    assert.equal(view.winnerIndex, NO_WINNER);
    assert.equal(view.winner, zeroAddress);
    assert.equal((await escrow.read.getDeposit([id]))[3], DEPOSIT_SETTLED);
    assert.equal(await balanceOf(token, buyer), 100_000n, 'full 45,000 refunded');
    assert.equal(await escrowBalance(token, escrow.address), 0n);

    await assert.rejects(send(buyer, rfq, 'reclaimEmpty', [id]), 'reclaim is one-shot');
  });

  void it('the buyer cannot reclaim an RFQ that has bids: close() and reveal must run instead', async function () {
    const { token, rfq, escrow, id } = await setupFunded(45_000n, 60n, 40n);
    await bid(rfq, sellerA, id, 40_000n, 10n);
    await travelPastDeadline();

    await assert.rejects(send(buyer, rfq, 'reclaimEmpty', [id]), 'bids exist → HasBids');
    assert.equal(await escrowBalance(token, escrow.address), 45_000n, 'escrow still holds the budget until reveal');
    assert.equal((await escrow.read.getDeposit([id]))[3], DEPOSIT_FUNDED);

    // The normal path still settles the bidder.
    const { revealReceipt, publicWinnerIndex } = await closeAndReveal(rfq, id);
    assert.equal(publicWinnerIndex, 0);
    assert.ok(parseEventLogs({ abi: escrow.abi, logs: revealReceipt.logs, eventName: 'WinnerPaid' })[0]);
    assert.equal(await balanceOf(token, sellerA), 40_000n);
    assert.equal(await balanceOf(token, buyer), 60_000n);
  });
});
