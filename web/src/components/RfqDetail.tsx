'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { zeroAddress, type Hash } from 'viem';

import { EXPLORER, MAX_DAYS, MAX_PRICE, NO_WINNER, SOTTO_ESCROW, SOTTO_RFQ } from '@/lib/chain';
import {
  errorMessage,
  fmtCountdown,
  fmtDate,
  fmtUnits,
  parseUnits6,
  shortAddr,
  shortHash,
} from '@/lib/format';
import { useRfqDetail } from '@/lib/hooks';
import {
  asBool,
  decryptOwn,
  decryptPublic,
  depositStateLabel,
  DEPOSIT,
  encryptUint64,
  explainRevert,
  FUNDING,
  hasBidFrom,
  MAX_BIDS,
  readWinnerPriceHandle,
  rfqPhase,
  writeRfq,
  type Tone,
} from '@/lib/rfq';
import { useNow, useWallet } from '@/lib/wallet';
import { AclMatrix } from './AclMatrix';
import { PhasePill } from './PhasePill';
import { AddressLink, Card, Field, Note, Sealed, Spinner, TxLink } from './ui';

type Notice = { tone: 'ok' | 'info' | 'warn'; text: string; hash?: Hash };

/** Plaintext from the private-view decrypt buttons. It belongs to the single wallet in `account`. */
type ViewState = { account?: string; busy?: string; error?: string; values: Record<string, string> };

export function RfqDetail({ id }: { id: number }) {
  const { data, loading, error, refresh } = useRfqDetail(id);
  const { account, sdk, walletClient, publicClient, connect, onRightChain, switchToBsc } = useWallet();
  const now = useNow();

  const [busy, setBusy] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const [notice, setNotice] = useState<Notice>();
  const [view, setView] = useState<ViewState>({ values: {} });
  const [priceInput, setPriceInput] = useState('');
  const [daysInput, setDaysInput] = useState('');

  const rfq = data?.rfq;
  const bids = useMemo(() => data?.bids ?? [], [data]);
  const deposit = data?.deposit;
  const myBid = useMemo(() => hasBidFrom(bids, account), [bids, account]);
  const isBuyer = Boolean(account && rfq && account.toLowerCase() === rfq.buyer.toLowerCase());
  const isWinner = Boolean(account && rfq?.revealed && rfq.winner !== zeroAddress && account.toLowerCase() === rfq.winner.toLowerCase());
  const ready = Boolean(sdk && walletClient && account && onRightChain);

  // A decryption result or refusal belongs to the wallet that asked for it. Tag the state with
  // the account so a freshly connected wallet never renders the previous wallet's plaintext or
  // error, and drop late results from a request that was issued for another account.
  const accountKey = account?.toLowerCase();
  const activeAccount = useRef(accountKey);
  activeAccount.current = accountKey;
  const revealed = view.account === accountKey ? view.values : {};
  const viewBusy = view.account === accountKey ? view.busy : undefined;
  const viewError = view.account === accountKey ? view.error : undefined;

  useEffect(() => {
    setView((prev) => (prev.account === accountKey ? prev : { values: {} }));
    setActionError(undefined);
    setNotice(undefined);
  }, [accountKey]);

  // Probe a losing bid that belongs to somebody else. A losing seller's own bid is readable by
  // them, so probing it would look like a leak when the ACL is working as designed.
  const losingProbe = useMemo(
    () =>
      accountKey
        ? bids.find((b) => b.index !== rfq?.winnerIndex && b.seller.toLowerCase() !== accountKey)
        : undefined,
    [bids, rfq?.winnerIndex, accountKey],
  );

  const waitOk = async (hash: Hash) => {
    const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
    if (receipt.status !== 'success') throw new Error(await explainRevert(publicClient, hash));
    return receipt;
  };

  const run = async (key: string, fn: () => Promise<Notice | void>) => {
    setBusy(key);
    setActionError(undefined);
    setNotice(undefined);
    try {
      const res = await fn();
      if (res) setNotice(res);
      refresh();
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(undefined);
    }
  };

  /** Decryption attempts from the "private view" card have their own busy slot, so a
   *  decryption click can never clear the busy state of an in-flight transaction. The result
   *  is written only while the wallet that asked for it is still connected. */
  const runView = async (
    key: string,
    fn: (apply: (valueKey: string, value: string) => void) => Promise<void>,
  ) => {
    const forAccount = accountKey;
    if (!forAccount) return;
    setView((prev) => ({
      account: forAccount,
      busy: key,
      error: undefined,
      values: prev.account === forAccount ? prev.values : {},
    }));
    const apply = (valueKey: string, value: string) => {
      if (activeAccount.current !== forAccount) return;
      setView((prev) =>
        prev.account === forAccount ? { ...prev, values: { ...prev.values, [valueKey]: value } } : prev,
      );
    };
    try {
      await fn(apply);
      if (activeAccount.current === forAccount) {
        setView((prev) => (prev.account === forAccount ? { ...prev, busy: undefined } : prev));
      }
    } catch (e) {
      if (activeAccount.current === forAccount) {
        setView((prev) =>
          prev.account === forAccount ? { ...prev, busy: undefined, error: errorMessage(e) } : prev,
        );
      }
    }
  };

  if (loading && !data) {
    return (
      <div className="empty row" style={{ justifyContent: 'center' }}>
        <Spinner /> Reading RFQ #{String(id).padStart(2, '0')} from BSC testnet…
      </div>
    );
  }

  if (!rfq) {
    return (
      <div className="stack">
        <Note tone="err">{error ?? `RFQ #${id} does not exist.`}</Note>
        <div>
          <Link className="btn btn-sm" href="/observer">
            ← Back to the ledger
          </Link>
        </div>
      </div>
    );
  }

  const phase = rfqPhase(rfq, now);
  const ended = now >= Number(rfq.deadline);
  const canBid =
    ready &&
    rfq.funding === FUNDING.Funded &&
    !rfq.closed &&
    !ended &&
    rfq.bidCount < 6 &&
    !isBuyer &&
    !myBid;

  // ── actions ────────────────────────────────────────────────────────────

  const attest = () =>
    run('attest', async () => {
      const pub = await decryptPublic(sdk!, rfq.fundingOkHandle);
      const hash = await writeRfq(walletClient!, account!, 'attestFunding', [
        BigInt(id),
        pub.handles,
        pub.abiEncodedClearValues,
        pub.decryptionProof,
      ]);
      await waitOk(hash);
      return {
        tone: asBool(pub.value) ? 'ok' : 'warn',
        text: asBool(pub.value)
          ? 'Proof of funds verified on-chain: FUNDED. Bidding is open.'
          : 'Proof of funds verified on-chain: UNFUNDED. This RFQ never opens and no funds moved.',
        hash,
      };
    });

  const close = () =>
    run('close', async () => {
      const hash = await writeRfq(walletClient!, account!, 'close', [BigInt(id)]);
      await waitOk(hash);
      return {
        tone: 'ok',
        text: 'close() scored every bid under FHE. Only the winner index is now publicly decryptable.',
        hash,
      };
    });

  const reveal = () =>
    run('reveal', async () => {
      const pub = await decryptPublic(sdk!, rfq.winnerIdxHandle);
      const hash = await writeRfq(walletClient!, account!, 'finalizeReveal', [
        BigInt(id),
        pub.handles,
        pub.abiEncodedClearValues,
        pub.decryptionProof,
      ]);
      await waitOk(hash);
      const idx = Number(pub.value);
      return {
        tone: idx === NO_WINNER ? 'info' : 'ok',
        text:
          idx === NO_WINNER
            ? 'Reveal finalized: no winner. The full budget was refunded from escrow to the buyer.'
            : `Reveal finalized and settled atomically: bid #${idx} won, was paid from escrow, and the buyer's encrypted change was refunded.`,
        hash,
      };
    });

  const reclaim = () =>
    run('reclaim', async () => {
      const hash = await writeRfq(walletClient!, account!, 'reclaimEmpty', [BigInt(id)]);
      await waitOk(hash);
      return {
        tone: 'ok',
        text: 'Empty RFQ closed. The full encrypted budget was refunded to your confidential balance.',
        hash,
      };
    });

  const submitBid = (e: FormEvent) => {
    e.preventDefault();
    void run('bid', async () => {
      let price: bigint;
      try {
        price = parseUnits6(priceInput);
      } catch (err) {
        throw new Error(err instanceof Error ? err.message : 'Bad price');
      }
      if (price <= 0n) throw new Error('Price must be greater than 0.');
      if (price > MAX_PRICE) throw new Error('Price must be at most 1,000,000,000 cUSDC (contract bound).');
      if (!/^\d+$/.test(daysInput.trim())) throw new Error('Delivery time must be a whole number of days.');
      const days = BigInt(daysInput.trim());
      if (days <= 0n || days > MAX_DAYS) throw new Error('Delivery time must be between 1 and 36,500 days (contract bound).');

      const enc = await encryptUint64(sdk!, SOTTO_RFQ, account!, [price, days]);
      const hash = await writeRfq(walletClient!, account!, 'submitBid', [
        BigInt(id),
        enc.encryptedValues[0],
        enc.encryptedValues[1],
        enc.inputProof,
      ]);
      await waitOk(hash);
      setPriceInput('');
      setDaysInput('');
      return { tone: 'ok', text: 'Bid sealed and submitted. Only you can decrypt it, unless you win.', hash };
    });
  };

  const decryptMine = (key: string, handle: Hash, format: (v: bigint) => string) =>
    runView(`dec-${key}`, async (apply) => {
      const value = await decryptOwn(sdk!, handle, SOTTO_RFQ);
      apply(key, format(value));
    });

  const decryptWeights = () =>
    runView('dec-weights', async (apply) => {
      const [wp, ws] = await Promise.all([
        decryptOwn(sdk!, rfq.wPriceHandle, SOTTO_RFQ),
        decryptOwn(sdk!, rfq.wSpeedHandle, SOTTO_RFQ),
      ]);
      apply('weights', `${wp} / ${ws}`);
    });

  const decryptWinning = () =>
    runView('dec-winning', async (apply) => {
      const handle = await readWinnerPriceHandle(publicClient, id);
      const value = await decryptOwn(sdk!, handle, SOTTO_RFQ);
      apply('winning', `${fmtUnits(value)} cUSDC`);
    });

  const tryDecryptWinning = () =>
    runView('try', async (apply) => {
      const handle = await readWinnerPriceHandle(publicClient, id);
      const value = await decryptOwn(sdk!, handle, SOTTO_RFQ);
      apply('try', `${fmtUnits(value)} cUSDC`);
    });

  const tryDecryptLosing = () =>
    runView('try-losing', async (apply) => {
      if (!losingProbe) throw new Error('No losing bid from another seller on this RFQ.');
      const value = await decryptOwn(sdk!, losingProbe.priceHandle, SOTTO_RFQ);
      apply('try', `${fmtUnits(value)} cUSDC`);
    });

  // ── render ─────────────────────────────────────────────────────────────

  const escrowTone: Tone =
    deposit?.state === DEPOSIT.Settled
      ? 'blue'
      : deposit?.state === DEPOSIT.Funded || deposit?.state === DEPOSIT.Pending
        ? 'green'
        : deposit?.state === DEPOSIT.Unfunded
          ? 'red'
          : 'muted';

  return (
    <div className="stack" style={{ gap: 22 }}>
      <div>
        <Link href="/observer" className="crumb">
          ← Public ledger
        </Link>
      </div>

      {error ? (
        <Note tone="err">Live refresh failed: {error}. Showing the last loaded state.</Note>
      ) : null}

      <div className="detail-head">
        <div>
          <div className="kicker" style={{ marginBottom: 10 }}>
            Lot · RFQ #{rfq.id}
          </div>
          <h1 className="detail-title">RFQ #{String(rfq.id).padStart(2, '0')}</h1>
          <div className="detail-meta">
            <span>
              buyer <AddressLink address={rfq.buyer} />
            </span>
            <span>
              deadline{' '}
              <strong>
                {fmtDate(rfq.deadline)}
                {rfq.funding === FUNDING.Funded && !rfq.closed
                  ? ended
                    ? ' · reached'
                    : ` · ${fmtCountdown(rfq.deadline, now)} left`
                  : ''}
              </strong>
            </span>
            <span>
              sealed bids{' '}
              <strong>
                {rfq.bidCount}/{MAX_BIDS}
              </strong>
            </span>
          </div>
        </div>
        <PhasePill rfq={rfq} />
      </div>

      {phase.key === 'awaiting-funding' ? (
        <Note tone="warn">
          The budget ciphertext is escrowed, but the KMS proof-of-funds attestation has not landed yet. No seller can
          bid until <span className="mono">attestFunding()</span> verifies the encrypted funding bit.
        </Note>
      ) : null}
      {phase.key === 'unfunded' ? (
        <Note tone="err">
          Unfunded. The buyer&apos;s confidential balance was short when this RFQ was created. ERC-7984 moved 0, the
          KMS proved it, and this RFQ never opened. No seller could bid and no funds moved.
        </Note>
      ) : null}
      {phase.key === 'open' ? (
        <Note tone="ok">
          Sealed bidding is open. Sellers submit an encrypted price and delivery time. Nobody can read them: not the
          buyer, not other sellers, not the platform.
        </Note>
      ) : null}
      {phase.key === 'empty' ? (
        <Note tone="warn">
          The deadline passed with no bids. The buyer can reclaim the escrowed budget, and the full amount goes back to
          their confidential balance.
        </Note>
      ) : null}
      {phase.key === 'ready-close' ? (
        <Note tone="info">
          Deadline reached. Anyone can call <span className="mono">close()</span>. FHEVM scores every bid
          homomorphically, enforces the budget gate and selects the winner.
        </Note>
      ) : null}
      {phase.key === 'ready-reveal' ? (
        <Note tone="info">
          <span className="mono">close()</span> scored the bids under FHE. Anyone can fetch the KMS signature for the
          winner index and finalize the reveal, which pays the winner and refunds the buyer&apos;s encrypted change in
          the same transaction.
        </Note>
      ) : null}
      {phase.key === 'settled' ? (
        <Note tone="ok">
          Settled. Winner <strong className="mono">{shortAddr(rfq.winner)}</strong> (bid #{rfq.winnerIndex}) was paid
          from escrow, and the buyer&apos;s encrypted change was refunded in the same transaction. Every losing bid
          stays sealed forever.
        </Note>
      ) : null}
      {phase.key === 'no-winner' ? (
        <Note>
          {rfq.bidCount === 0
            ? 'Closed with no winner: the RFQ received no bids. The full budget was refunded from escrow to the buyer.'
            : 'Closed with no winner: no bid was within the encrypted budget. The full budget was refunded from escrow to the buyer.'}
        </Note>
      ) : null}

      <div className="detail-grid">
        {/* ── left column ─────────────────────────────────────────────── */}
        <div className="stack">
          <Card>
            <div className="card-head">
              <div>
                <div className="card-title">Sealed bids ({bids.length}/6)</div>
                <div className="card-sub">
                  What the chain stores: a wallet and two ciphertext handles. The numbers never appear in plaintext.
                </div>
              </div>
            </div>

            {bids.length === 0 ? (
              <div className="empty">
                {rfq.funding === FUNDING.Funded && !rfq.closed
                  ? 'No sealed bids yet. Be the first.'
                  : 'No bids were submitted.'}
              </div>
            ) : (
              <div>
                {bids.map((b) => {
                  const mine = account && b.seller.toLowerCase() === account.toLowerCase();
                  const won = rfq.revealed && rfq.winner !== zeroAddress && b.seller.toLowerCase() === rfq.winner.toLowerCase();
                  return (
                    <div className="bid-row" key={b.index}>
                      <span className="bid-index">#{b.index}</span>
                      <span className="bid-seller">
                        {shortAddr(b.seller)}
                        {mine ? (
                          <span className="pill tone-amber" style={{ marginLeft: 8 }}>
                            you
                          </span>
                        ) : null}
                      </span>
                      <div className="bid-handles">
                        <Sealed handle={b.priceHandle} label="price" />
                        <Sealed handle={b.deliveryDaysHandle} label="days" />
                      </div>
                      {won ? <span className="pill tone-green">winner</span> : null}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card>
            <div className="card-head">
              <div>
                <div className="card-title">Your private view</div>
                <div className="card-sub">
                  Values the on-chain ACL allows <em>your wallet</em> to decrypt through the Zama relayer. Decrypted in
                  your browser, never stored.
                </div>
              </div>
            </div>

            {!account ? (
              <div className="row">
                <button className="btn btn-sm" type="button" onClick={() => void connect()}>
                  Connect wallet
                </button>
                <span className="hint">to decrypt values you are entitled to.</span>
              </div>
            ) : !onRightChain ? (
              <div className="row">
                <button className="btn btn-sm" type="button" onClick={() => void switchToBsc()}>
                  Switch to BSC testnet
                </button>
              </div>
            ) : (
              <div className="stack-sm">
                {isBuyer ? (
                  <SecretRow
                    label="Your encrypted budget"
                    handle={rfq.budgetHandle}
                    value={revealed.budget}
                    busy={viewBusy === 'dec-budget'}
                    onDecrypt={() => void decryptMine('budget', rfq.budgetHandle, (v) => `${fmtUnits(v)} cUSDC`)}
                  />
                ) : null}

                {isBuyer ? (
                  <SecretRow
                    label="Your encrypted scoring weights (price / speed)"
                    handle={rfq.wPriceHandle}
                    value={revealed.weights}
                    busy={viewBusy === 'dec-weights'}
                    onDecrypt={() => void decryptWeights()}
                  />
                ) : null}

                {myBid ? (
                  <>
                    <SecretRow
                      label="Your bid: price"
                      handle={myBid.priceHandle}
                      value={revealed['bid-price']}
                      busy={viewBusy === 'dec-bid-price'}
                      onDecrypt={() =>
                        void decryptMine('bid-price', myBid.priceHandle, (v) => `${fmtUnits(v)} cUSDC`)
                      }
                    />
                    <SecretRow
                      label="Your bid: delivery time"
                      handle={myBid.deliveryDaysHandle}
                      value={revealed['bid-days']}
                      busy={viewBusy === 'dec-bid-days'}
                      onDecrypt={() => void decryptMine('bid-days', myBid.deliveryDaysHandle, (v) => `${v} days`)}
                    />
                  </>
                ) : null}

                {rfq.revealed && rfq.winner !== zeroAddress && (isBuyer || isWinner) ? (
                  <SecretRow
                    label={isWinner ? 'You won: amount paid to you' : 'Winning amount paid from escrow'}
                    handle={data?.bids.find((b) => b.index === rfq.winnerIndex)?.priceHandle}
                    value={revealed.winning}
                    busy={viewBusy === 'dec-winning'}
                    onDecrypt={() => void decryptWinning()}
                  />
                ) : null}

                {rfq.revealed && rfq.winner !== zeroAddress && !isBuyer && !isWinner ? (
                  <div className="stack-sm">
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <div>
                        <div className="secret-label">Winning amount</div>
                        <div className="hint">
                          Your wallet is not the buyer and not the winning seller. The ACL should refuse you.
                        </div>
                      </div>
                      <div className="row" style={{ gap: 8 }}>
                        <button
                          className="btn btn-sm"
                          type="button"
                          disabled={viewBusy === 'try'}
                          onClick={() => void tryDecryptWinning()}
                        >
                          {viewBusy === 'try' ? <Spinner /> : null}
                          Try to decrypt it anyway
                        </button>
                        {losingProbe ? (
                          <button
                            className="btn btn-sm btn-ghost"
                            type="button"
                            disabled={viewBusy === 'try-losing'}
                            onClick={() => void tryDecryptLosing()}
                          >
                            {viewBusy === 'try-losing' ? <Spinner /> : null}
                            Try a losing bid
                          </button>
                        ) : null}
                      </div>
                    </div>
                    {revealed.try ? (
                      <Note tone="warn">
                        Unexpected: decryption returned {revealed.try}. That would mean an ACL leak. Please report it.
                      </Note>
                    ) : null}
                  </div>
                ) : null}

                {!isBuyer && !myBid && !(rfq.revealed && rfq.winner !== zeroAddress) ? (
                  <div className="hint">
                    Your wallet is an observer on this RFQ. The ACL grants you nothing to decrypt. Try the winning
                    amount after the reveal to see the refusal.
                  </div>
                ) : null}

                {viewError ? (
                  <div style={{ marginTop: 4 }}>
                    <Note tone="err">{viewError}</Note>
                  </div>
                ) : null}
              </div>
            )}
          </Card>

          <Card>
            <AclMatrix rfq={rfq} bids={bids} />
          </Card>
        </div>

        {/* ── right column ────────────────────────────────────────────── */}
        <div className="stack">
          <Card>
            <div className="card-head">
              <div>
                <div className="card-title">Escrow</div>
                <div className="card-sub">
                  SottoEscrow holds the budget ciphertext. Only the RFQ contract can move funds, and only after a
                  KMS-verified reveal.
                </div>
              </div>
              <span className={`pill tone-${escrowTone}`}>{depositStateLabel(deposit?.state ?? 0)}</span>
            </div>

            <dl className="kv">
              <dt>Contracts</dt>
              <dd className="stack-sm" style={{ gap: 4 }}>
                <span>
                  <span className="muted small">auction </span>
                  <AddressLink address={SOTTO_RFQ} label={shortAddr(SOTTO_RFQ)} />
                </span>
                <span>
                  <span className="muted small">vault&nbsp;&nbsp;&nbsp;</span>
                  <AddressLink address={SOTTO_ESCROW} label={shortAddr(SOTTO_ESCROW)} />
                </span>
              </dd>
              <dt>Escrowed amount</dt>
              <dd>
                <Sealed handle={deposit?.amountHandle} label="ciphertext" />
                <div className="hint" style={{ marginTop: 4 }}>
                  Same handle as the RFQ budget: {deposit && deposit.amountHandle === rfq.budgetHandle ? 'identical ✓' : 'not set'}
                </div>
              </dd>
              <dt>Funding proof</dt>
              <dd>
                {rfq.funding === FUNDING.Pending ? (
                  <span className="pill tone-amber">pending</span>
                ) : rfq.funding === FUNDING.Funded ? (
                  <>
                    <span className="pill tone-green">funded = true</span>{' '}
                    <span className="hint">public 1-bit KMS attestation</span>
                  </>
                ) : (
                  <span className="pill tone-red">unfunded = false</span>
                )}
                <div style={{ marginTop: 6 }}>
                  <Sealed handle={rfq.fundingOkHandle} label="bit handle" />
                </div>
              </dd>
              {rfq.revealed ? (
                <>
                  <dt>Settlement</dt>
                  <dd>
                    {rfq.winner !== zeroAddress ? (
                      <>
                        Winner paid <span className="mono">{shortAddr(rfq.winner)}</span>; buyer refunded{' '}
                        <span className="mono">budget - price</span> (encrypted), atomically in the reveal tx.
                      </>
                    ) : (
                      <>Full budget refunded to the buyer.</>
                    )}
                  </dd>
                </>
              ) : null}
            </dl>
          </Card>

          <Card>
            <div className="card-head">
              <div>
                <div className="card-title">Actions</div>
                <div className="card-sub">
                  Anyone can push the protocol forward. Only the buyer can reclaim an empty RFQ.
                </div>
              </div>
            </div>

            {!account ? (
              <div className="row">
                <button className="btn btn-primary" type="button" onClick={() => void connect()}>
                  Connect wallet
                </button>
                <span className="hint">to create, bid, close or reveal.</span>
              </div>
            ) : !onRightChain ? (
              <button className="btn btn-primary" type="button" onClick={() => void switchToBsc()}>
                Switch to BSC testnet
              </button>
            ) : (
              <div className="stack-sm">
                {rfq.funding === FUNDING.Pending ? (
                  <>
                    <button className="btn btn-primary" type="button" disabled={Boolean(busy)} onClick={() => void attest()}>
                      {busy === 'attest' ? <Spinner /> : null}
                      Verify proof of funds
                    </button>
                    <div className="hint">
                      Asks the KMS to publicly decrypt the single funding bit, then calls{' '}
                      <span className="mono">attestFunding()</span> with the signatures. No amount is revealed.
                    </div>
                  </>
                ) : null}

                {canBid ? (
                  <form className="stack-sm" onSubmit={submitBid}>
                    <div className="form-grid two">
                      <Field label="Your price (cUSDC)" hint="whole USDC, e.g. 40000">
                        <input
                          className="input"
                          inputMode="decimal"
                          placeholder="40000"
                          value={priceInput}
                          onChange={(e) => setPriceInput(e.target.value)}
                          required
                        />
                      </Field>
                      <Field label="Delivery (days)" hint="whole days from award">
                        <input
                          className="input"
                          inputMode="numeric"
                          placeholder="14"
                          value={daysInput}
                          onChange={(e) => setDaysInput(e.target.value)}
                          required
                        />
                      </Field>
                    </div>
                    <button className="btn btn-primary" type="submit" disabled={Boolean(busy)}>
                      {busy === 'bid' ? <Spinner /> : null}
                      {busy === 'bid' ? 'Encrypting & sealing…' : 'Seal & submit bid'}
                    </button>
                    <div className="hint">
                      Submit before the countdown ends: the window starts when createRfq is mined, and browser
                      encryption plus the wallet confirmation take about 15 to 30 seconds. Encrypted in your browser
                      (FHEVM input proof) before it leaves the device. Score ={' '}
                      <span className="mono">wPrice × price + wSpeed × days</span>; bids above the buyer&apos;s
                      budget are gated out under encryption. One bid per wallet, no edits.
                    </div>
                  </form>
                ) : null}

                {rfq.funding === FUNDING.Funded && !rfq.closed && !ended && !canBid ? (
                  <div className="hint">
                    {isBuyer
                      ? 'You are the buyer. Share this page. Sellers submit sealed bids until the deadline.'
                      : myBid
                        ? 'Your bid is sealed. It cannot be edited or withdrawn. Wait for the deadline.'
                        : rfq.bidCount >= 6
                          ? 'This auction is full (6 bids is the FHEVM HCU ceiling).'
                          : ''}
                  </div>
                ) : null}

                {rfq.funding === FUNDING.Funded && !rfq.closed && ended && rfq.bidCount > 0 ? (
                  <>
                    <button className="btn btn-primary" type="button" disabled={Boolean(busy)} onClick={() => void close()}>
                      {busy === 'close' ? <Spinner /> : null}
                      {busy === 'close'
                        ? 'Scoring under FHE…'
                        : `Close & score ${rfq.bidCount} sealed bid${rfq.bidCount === 1 ? '' : 's'}`}
                    </button>
                    <div className="hint">
                      Runs FHE scoring, the budget gate and argmin over every bid in one transaction. Only the winner
                      index becomes publicly decryptable.
                    </div>
                  </>
                ) : null}

                {rfq.funding === FUNDING.Funded && !rfq.closed && ended && rfq.bidCount === 0 ? (
                  isBuyer ? (
                    <>
                      <button className="btn btn-primary" type="button" disabled={Boolean(busy)} onClick={() => void reclaim()}>
                        {busy === 'reclaim' ? <Spinner /> : null}
                        Reclaim escrowed budget
                      </button>
                      <div className="hint">Refunds the full encrypted budget to your confidential balance.</div>
                    </>
                  ) : (
                    <div className="hint">No bids arrived. Only the buyer can reclaim the escrowed budget.</div>
                  )
                ) : null}

                {rfq.closed && !rfq.revealed ? (
                  <>
                    <button className="btn btn-primary" type="button" disabled={Boolean(busy)} onClick={() => void reveal()}>
                      {busy === 'reveal' ? <Spinner /> : null}
                      {busy === 'reveal' ? 'Verifying KMS proof…' : 'Reveal winner & settle'}
                    </button>
                    <div className="hint">
                      Publicly decrypts the winner index via the KMS, verifies the signature on-chain, then pays the
                      winner and refunds the buyer&apos;s encrypted change atomically.
                    </div>
                  </>
                ) : null}

                {rfq.revealed ? (
                  <div className="stack-sm">
                    {rfq.winner !== zeroAddress ? (
                      <div>
                        <div className="stat-label">Winner</div>
                        <div className="row" style={{ marginTop: 4 }}>
                          <AddressLink address={rfq.winner} />
                          <span className="chip">bid #{rfq.winnerIndex}</span>
                        </div>
                      </div>
                    ) : (
                      <div className="hint">No winner. Escrow refunded in full.</div>
                    )}
                    <div className="hint">
                      Settlement is final and one-shot. There are no further actions on this RFQ.
                    </div>
                  </div>
                ) : null}

                {notice ? (
                  <Note tone={notice.tone}>
                    {notice.text}
                    {notice.hash ? (
                      <>
                        {' '}
                        <TxLink hash={notice.hash} />
                      </>
                    ) : null}
                  </Note>
                ) : null}
                {actionError ? <Note tone="err">{actionError}</Note> : null}
              </div>
            )}
          </Card>

          <Card className="flat">
            <div className="stat-label" style={{ marginBottom: 10 }}>
              What the public learns
            </div>
            <div className="stack-sm small">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="muted">Budget</span>
                <Sealed handle={rfq.budgetHandle} />
              </div>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="muted">Weights</span>
                <Sealed handle={rfq.wPriceHandle} />
              </div>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="muted">Funding bit</span>
                <span className="mono tiny">
                  {rfq.funding === FUNDING.Pending ? 'not yet public' : rfq.funding === FUNDING.Funded ? 'true' : 'false'}
                </span>
              </div>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="muted">Winner index</span>
                <span className="mono tiny">
                  {rfq.revealed
                    ? rfq.winnerIndex === NO_WINNER
                      ? 'no winner'
                      : `#${rfq.winnerIndex}`
                    : rfq.closed
                      ? 'publicly decryptable'
                      : 'sealed'}
                </span>
              </div>
              <div className="divider" style={{ margin: '4px 0' }} />
              <div className="hint">
                That is the entire public transcript: one funding bit per RFQ and the winner index after reveal.
                Budget, weights, every losing bid and the winning amount never become public.
              </div>
              <div className="tiny">
                <a href={`${EXPLORER}/address/${SOTTO_RFQ}`} target="_blank" rel="noreferrer" className="muted">
                  SottoRFQ {shortHash(SOTTO_RFQ)} ↗
                </a>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function SecretRow({
  label,
  handle,
  value,
  busy,
  onDecrypt,
}: {
  label: string;
  handle?: Hash;
  value?: string;
  busy: boolean;
  onDecrypt: () => void;
}) {
  return (
    <div className="secret-row">
      <div style={{ minWidth: 0 }}>
        <div className="secret-label">{label}</div>
        <div style={{ marginTop: 5 }}>
          {value ? <span className="secret-val">{value}</span> : <Sealed handle={handle} />}
        </div>
      </div>
      {value ? (
        <span className="pill tone-green">decrypted by you</span>
      ) : (
        <button className="btn btn-sm" type="button" disabled={busy} onClick={onDecrypt}>
          {busy ? <Spinner /> : null}
          Decrypt
        </button>
      )}
    </div>
  );
}
