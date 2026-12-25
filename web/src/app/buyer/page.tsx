'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { parseEventLogs, type Hash } from 'viem';

import { ConnectGate } from '@/components/ConnectGate';
import { RfqCard } from '@/components/RfqCard';
import { Card, Field, Note, Spinner, TxLink } from '@/components/ui';
import {
  CUSDCMOCK,
  MAX_DAYS,
  MAX_PRICE,
  MAX_WEIGHT,
  SOTTO_ESCROW,
  SOTTO_RFQ,
  SOTTO_RFQ_ABI,
} from '@/lib/chain';
import { errorMessage, fmtUnits, parseUnits6, shortAddr } from '@/lib/format';
import { useRfqList } from '@/lib/hooks';
import {
  decryptPublic,
  encryptUint64,
  explainRevert,
  isOperator,
  mintUsdc,
  readPublicUsdc,
  readRfq,
  setEscrowOperator,
  writeRfq,
} from '@/lib/rfq';
import { useWallet } from '@/lib/wallet';

type Notice = { tone: 'ok' | 'info' | 'warn'; text: string; hash?: Hash };

export default function BuyerPage() {
  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="page-hero">
        <div className="eyebrow">Buyer console</div>
        <h1 className="page-title">
          Post a job. <em>Seal your budget.</em>
        </h1>
        <p className="lead">
          Shield test USDC into cUSDCMock, then post an RFQ with an encrypted budget and encrypted scoring weights. The
          budget ciphertext moves into escrow and the KMS attests one bit, <em>funded</em>, before any seller can bid.
          Nobody learns your numbers. Not even the platform.
        </p>
      </div>

      <ConnectGate what="post a funded RFQ">
        <BuyerConsole />
      </ConnectGate>
    </div>
  );
}

function BuyerConsole() {
  const { account, sdk, walletClient, publicClient } = useWallet();
  const router = useRouter();

  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<Notice>();

  const [publicBal, setPublicBal] = useState<bigint>();
  const [confBal, setConfBal] = useState<string>();
  const [operatorOk, setOperatorOk] = useState<boolean>();
  const [tick, setTick] = useState(0);

  const [mintAmt, setMintAmt] = useState('50000');
  const [shieldAmt, setShieldAmt] = useState('45000');

  const [budget, setBudget] = useState('45000');
  const [wPrice, setWPrice] = useState('60');
  const [wSpeed, setWSpeed] = useState('40');
  const [windowMin, setWindowMin] = useState('5');

  const refresh = useCallback(() => setTick((t) => t + 1), []);
  const { data: rfqs } = useRfqList(8000);
  const mine = rfqs.filter((r) => r.buyer.toLowerCase() === account?.toLowerCase());

  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    const load = async () => {
      try {
        const [pb, op] = await Promise.all([readPublicUsdc(publicClient, account), isOperator(publicClient, account)]);
        if (!cancelled) {
          setPublicBal(pb);
          setOperatorOk(op);
        }
      } catch {
        // keep last known values on a transient RPC hiccup
      }
    };
    void load();
    const timer = window.setInterval(load, 7000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [publicClient, account, tick]);

  const waitOk = async (hash: Hash) => {
    const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 240_000 });
    if (receipt.status !== 'success') throw new Error(await explainRevert(publicClient, hash));
    return receipt;
  };

  const run = async (key: string, fn: () => Promise<Notice | void>) => {
    setBusy(key);
    setError(undefined);
    setNotice(undefined);
    try {
      const res = await fn();
      if (res) setNotice(res);
      refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(undefined);
    }
  };

  // ── funding steps ──────────────────────────────────────────────────────

  const handleMint = () =>
    run('mint', async () => {
      const units = parseUnits6(mintAmt);
      const hash = await mintUsdc(walletClient!, account!, units);
      await waitOk(hash);
      return { tone: 'ok', text: `Minted ${fmtUnits(units)} test USDC to your public balance.`, hash };
    });

  const handleShield = () =>
    run('shield', async () => {
      const units = parseUnits6(shieldAmt);
      const wrapped = sdk!.createWrappedToken(CUSDCMOCK);
      const res = await wrapped.shield(units);
      if (res.receipt.status !== 'success') throw new Error(`Shield reverted: ${res.txHash}`);
      return {
        tone: 'ok',
        text: `Shielded ${fmtUnits(units)} USDC into cUSDCMock. Your confidential balance is now encrypted on-chain.`,
        hash: res.txHash as Hash,
      };
    });

  const handleOperator = () =>
    run('operator', async () => {
      const hash = await setEscrowOperator(walletClient!, account!);
      await waitOk(hash);
      return {
        tone: 'ok',
        text: 'Escrow approved as ERC-7984 operator. It can pull your encrypted budget for RFQs you create, and nothing else.',
        hash,
      };
    });

  const handleCheckConf = () =>
    run('conf', async () => {
      const wrapped = sdk!.createWrappedToken(CUSDCMOCK);
      try {
        const bal = await wrapped.balanceOf(account!);
        setConfBal(fmtUnits(BigInt(bal)));
      } catch (e) {
        // Never report a failed decryption as a zero balance.
        throw new Error(`Could not decrypt your confidential balance: ${errorMessage(e)}`);
      }
    });

  // ── create RFQ ─────────────────────────────────────────────────────────

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    void run('create', async () => {
      let budgetUnits: bigint;
      try {
        budgetUnits = parseUnits6(budget);
      } catch (err) {
        throw new Error(err instanceof Error ? err.message : 'Bad budget');
      }
      if (budgetUnits <= 0n) throw new Error('Budget must be greater than 0.');
      if (budgetUnits > MAX_PRICE) throw new Error('Budget must be at most 1,000,000,000 cUSDC (contract bound).');
      if (!/^\d+$/.test(wPrice.trim()) || !/^\d+$/.test(wSpeed.trim())) {
        throw new Error('Weights must be whole numbers, e.g. 60 and 40.');
      }
      const wp = BigInt(wPrice.trim());
      const ws = BigInt(wSpeed.trim());
      if (wp <= 0n || ws <= 0n) throw new Error('Both weights must be at least 1.');
      if (wp > MAX_WEIGHT || ws > MAX_WEIGHT) {
        throw new Error(`Each weight must be at most ${MAX_WEIGHT.toLocaleString()} (contract bound).`);
      }
      const mins = Number(windowMin);
      if (!Number.isFinite(mins) || mins < 5 || mins > 43_200) {
        throw new Error('Bidding window must be between 5 minutes and 30 days.');
      }
      if (!operatorOk) throw new Error('Approve the escrow as operator first (step 3).');

      // Client-side courtesy check: the escrow pulls cUSDCMock, not public USDC.
      // The authoritative check is still the on-chain KMS funding bit, so if the
      // decryption itself fails we let createRfq decide instead of blocking the user.
      setBusy('create-check');
      try {
        const conf = BigInt(await sdk!.createWrappedToken(CUSDCMOCK).balanceOf(account!));
        setConfBal(fmtUnits(conf));
        if (conf < budgetUnits) {
          throw new Error(
            `Your confidential balance is ${fmtUnits(conf)} cUSDC, below the budget of ${fmtUnits(budgetUnits)}. Shield more in step 2 first (public USDC does not count).`,
          );
        }
      } catch (e) {
        if (e instanceof Error && e.message.includes('below the budget')) throw e;
        // Decryption unavailable (no ciphertext yet or relayer hiccup): do not treat it as zero.
      }

      setBusy('create-encrypt');
      const enc = await encryptUint64(sdk!, SOTTO_RFQ, account!, [budgetUnits, wp, ws]);

      // Read the block AFTER encryption and add a 60 s buffer: the deadline is an argument, and
      // the clock only starts when the transaction is mined. Without the buffer the wallet
      // confirmation time was silently eaten from the window (29 s in the first live run).
      const block = await publicClient.getBlock();
      const deadline = block.timestamp + BigInt(Math.round(mins * 60)) + 60n;

      setBusy('create-tx');
      const hash = await writeRfq(walletClient!, account!, 'createRfq', [
        enc.encryptedValues[0],
        enc.encryptedValues[1],
        enc.encryptedValues[2],
        enc.inputProof,
        deadline,
      ]);
      let receipt;
      try {
        receipt = await waitOk(hash);
      } catch (e) {
        throw new Error(
          `createRfq was sent (${hash}) but confirmation failed: ${errorMessage(e)}. Check the explorer before retrying so you do not post a duplicate RFQ.`,
        );
      }

      // Read the new id from the RfqCreated event in this receipt, not from rfqCount (another
      // buyer could create an RFQ in the same block).
      const created = parseEventLogs({ abi: SOTTO_RFQ_ABI, logs: receipt.logs, eventName: 'RfqCreated' })[0];
      if (!created) throw new Error(`createRfq succeeded (${hash}) but no RfqCreated event was found.`);
      const id = Number((created.args as { id: bigint }).id);

      // Step 5 (automatic): prove the funding bit with the KMS, then open bidding.
      setBusy('create-attest');
      try {
        const view = await readRfq(publicClient, id);
        const pub = await decryptPublic(sdk!, view.fundingOkHandle);
        const attestHash = await writeRfq(walletClient!, account!, 'attestFunding', [
          BigInt(id),
          pub.handles,
          pub.abiEncodedClearValues,
          pub.decryptionProof,
        ]);
        await waitOk(attestHash);
        refresh();
        router.push(`/rfq/${id}`);
      } catch (attestErr) {
        // Surface the reason; the RFQ page still offers "Verify proof of funds" as a retry.
        refresh();
        return {
          tone: 'warn',
          text: `RFQ #${id} is created and its budget is escrowed, but the automatic proof-of-funds relay failed (${errorMessage(attestErr)}). Open RFQ #${id} and press "Verify proof of funds" to retry.`,
        };
      }
    });
  };

  const creating =
    busy === 'create' ||
    busy === 'create-check' ||
    busy === 'create-encrypt' ||
    busy === 'create-tx' ||
    busy === 'create-attest';
  const createLabel =
    busy === 'create-check'
      ? 'Checking your confidential balance…'
      : busy === 'create-encrypt'
        ? 'Encrypting in your browser…'
        : busy === 'create-tx'
          ? 'Escrowing your encrypted budget…'
          : busy === 'create-attest'
            ? 'Proving funds with the KMS…'
            : 'Create funded RFQ';

  return (
    <div className="stack" style={{ gap: 18 }}>
      {/* ── wallet + funding ─────────────────────────────────────────── */}
      <Card>
        <div className="card-head">
          <div>
            <div className="card-title">
              Fund your wallet <span className="tag-live">steps 1 to 3</span>
            </div>
            <div className="card-sub">
              Connected as <span className="mono">{shortAddr(account)}</span> · settlement asset is cUSDCMock{' '}
              <span className="mono">{shortAddr(CUSDCMOCK)}</span>
            </div>
          </div>
          <span className={`pill tone-${operatorOk ? 'green' : 'amber'}`}>
            {operatorOk ? 'escrow approved as operator' : 'escrow not yet approved'}
          </span>
        </div>

        <div className="grid">
          <div className="step-box">
            <div className="step-label">01 / Public test USDC</div>
            <div className="stat">{publicBal === undefined ? '…' : fmtUnits(publicBal)}</div>
            <div className="row">
              <input
                className="input"
                style={{ maxWidth: 130 }}
                inputMode="decimal"
                value={mintAmt}
                onChange={(e) => setMintAmt(e.target.value)}
                aria-label="USDC to mint"
              />
              <button className="btn btn-sm" type="button" disabled={busy === 'mint'} onClick={() => void handleMint()}>
                {busy === 'mint' ? <Spinner /> : null}
                Mint
              </button>
            </div>
            <div className="hint">
              USDCMock has an open faucet on BSC testnet. Anyone can mint. Need tBNB for gas? Use the{' '}
              <a className="link-seal" href="https://www.bnbchain.org/en/testnet-faucet" target="_blank" rel="noreferrer">
                BNB testnet faucet
              </a>
              .
            </div>
          </div>

          <div className="step-box">
            <div className="step-label">02 / Shield to cUSDCMock</div>
            <div className="stat">{confBal === undefined ? '•••' : confBal}</div>
            <div className="row">
              <input
                className="input"
                style={{ maxWidth: 130 }}
                inputMode="decimal"
                value={shieldAmt}
                onChange={(e) => setShieldAmt(e.target.value)}
                aria-label="USDC to shield"
              />
              <button className="btn btn-sm" type="button" disabled={busy === 'shield'} onClick={() => void handleShield()}>
                {busy === 'shield' ? <Spinner /> : null}
                Shield
              </button>
              <button
                className="btn btn-sm btn-ghost"
                type="button"
                disabled={busy === 'conf'}
                onClick={() => void handleCheckConf()}
              >
                {busy === 'conf' ? <Spinner /> : null}
                Decrypt balance
              </button>
            </div>
            <div className="hint">
              Shield signs two txs the first time (approve + wrap). Only your wallet can decrypt the balance.
            </div>
          </div>

          <div className="step-box">
            <div className="step-label">03 / Approve escrow as operator</div>
            <div className="stat">{operatorOk ? 'Ready' : 'One tx'}</div>
            <div className="row">
              <button
                className="btn btn-sm"
                type="button"
                disabled={busy === 'operator' || operatorOk === true}
                onClick={() => void handleOperator()}
              >
                {busy === 'operator' ? <Spinner /> : null}
                {operatorOk ? 'Approved ✓' : 'Approve escrow'}
              </button>
            </div>
            <div className="hint">
              ERC-7984 <span className="mono">setOperator</span> lets{' '}
              <span className="mono">{shortAddr(SOTTO_ESCROW)}</span> pull your encrypted budget when you create an
              RFQ. It cannot touch anything else.
            </div>
          </div>
        </div>
      </Card>

      {/* ── create form ──────────────────────────────────────────────── */}
      <Card>
        <div className="card-head">
          <div>
            <div className="card-title">
              Post the RFQ <span className="tag-live">steps 4 and 5</span>
            </div>
            <div className="card-sub">
              Budget and weights are encrypted in your browser before they leave the device. The budget ciphertext is
              escrowed, the KMS attests one bit (<em>funded</em>), and bidding opens.
            </div>
          </div>
        </div>

        <form className="stack" style={{ gap: 14 }} onSubmit={handleCreate}>
          <div className="form-grid">
            <Field label="Budget (cUSDC, max you'll pay)" hint="whole USDC, e.g. 45000">
              <input
                className="input"
                inputMode="decimal"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                required
              />
            </Field>
            <Field label="Weight: price" hint="score = wPrice × price + wSpeed × days">
              <input
                className="input"
                inputMode="numeric"
                value={wPrice}
                onChange={(e) => setWPrice(e.target.value)}
                required
              />
            </Field>
            <Field label="Weight: speed (days)" hint="higher = faster delivery matters more">
              <input
                className="input"
                inputMode="numeric"
                value={wSpeed}
                onChange={(e) => setWSpeed(e.target.value)}
                required
              />
            </Field>
          </div>

          <div className="form-grid two">
            <Field label="Bidding window" hint="Sellers can bid until this elapses, then anyone can close(). The countdown starts when createRfq is mined, before attestFunding, and a 60 s confirmation buffer is added. 5 minutes is the practical minimum: a 3-minute run fit only two seller bids live.">
              <select className="input" value={windowMin} onChange={(e) => setWindowMin(e.target.value)}>
                <option value="5">5 minutes (GATE C / walkthrough)</option>
                <option value="10">10 minutes</option>
                <option value="30">30 minutes</option>
                <option value="60">1 hour</option>
                <option value="1440">1 day</option>
              </select>
            </Field>
            <div className="field">
              <span className="label">Contract</span>
              <div className="row" style={{ paddingTop: 6 }}>
                <span className="chip">SottoRFQ {shortAddr(SOTTO_RFQ)}</span>
                <span className="chip">escrow {shortAddr(SOTTO_ESCROW)}</span>
              </div>
            </div>
          </div>

          <div className="row">
            <button className="btn btn-primary" type="submit" disabled={creating}>
              {creating ? <Spinner /> : null}
              {createLabel}
            </button>
            <span className="hint">
              Sellers see only that a funded RFQ exists. They never see the budget or the weights.
            </span>
          </div>
        </form>

        {error ? (
          <div style={{ marginTop: 14 }}>
            <Note tone="err">{error}</Note>
          </div>
        ) : null}
        {notice ? (
          <div style={{ marginTop: 14 }}>
            <Note tone={notice.tone}>
              {notice.text} {notice.hash ? <TxLink hash={notice.hash} /> : null}
            </Note>
          </div>
        ) : null}
      </Card>

      {/* ── your RFQs ────────────────────────────────────────────────── */}
      <div>
        <div className="section-head">
          <div>
            <div className="kicker">Your lots</div>
            <h2>Your RFQs</h2>
            <p className="section-note">
              Open one to watch bids arrive, reveal the winner or reclaim an empty auction.
            </p>
          </div>
        </div>
        {mine.length === 0 ? (
          <div className="empty">
            No RFQs from <span className="mono">{shortAddr(account)}</span> yet. Create the first one above.
          </div>
        ) : (
          <div className="grid">
            {mine.map((r) => (
              <RfqCard key={r.id} rfq={r} />
            ))}
          </div>
        )}
        <div className="hint" style={{ marginTop: 14 }}>
          Looking for something to bid on?{' '}
          <Link href="/seller" className="link-seal">
            Open the seller console →
          </Link>
        </div>
      </div>
    </div>
  );
}
