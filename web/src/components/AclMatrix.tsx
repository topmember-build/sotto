'use client';

import { useEffect, useState } from 'react';
import type { Address } from 'viem';
import { zeroAddress } from 'viem';

import { OWNER, STRANGER } from '@/lib/chain';
import { shortAddr } from '@/lib/format';
import {
  readBudgetReadable,
  readPriceReadable,
  type BidView,
  type RfqView,
} from '@/lib/rfq';
import { useWallet } from '@/lib/wallet';

type Row = {
  label: string;
  address: Address;
  budget: boolean | null;
  bids: (boolean | null)[];
};

/**
 * Live ACL truth table, read from the contract's `isBudgetReadable` / `isPriceReadable`
 * views (which call FHE.isAllowed on the actual ciphertext handles).
 */
export function AclMatrix({ rfq, bids }: { rfq: RfqView; bids: BidView[] }) {
  const { publicClient } = useWallet();
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string>();

  const bidKey = bids.map((b) => b.seller).join(',');
  const winner = rfq.revealed && rfq.winner !== zeroAddress ? rfq.winner : undefined;

  useEffect(() => {
    let cancelled = false;
    const people: { label: string; address: Address }[] = [{ label: 'Platform owner', address: OWNER }];
    const seen = new Set<string>([OWNER.toLowerCase()]);
    const add = (label: string, address?: Address) => {
      if (!address || address === zeroAddress) return;
      const key = address.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      people.push({ label, address });
    };
    add('Buyer', rfq.buyer);
    add('Winning seller', winner);
    const loser = bids.find(
      (b) => b.seller.toLowerCase() !== winner?.toLowerCase() && b.seller.toLowerCase() !== rfq.buyer.toLowerCase(),
    );
    add('Losing seller', loser?.seller);
    add('Stranger', STRANGER);

    void (async () => {
      try {
        const next = await Promise.all(
          people.map(async (p) => {
            const [budget, ...bidFlags] = await Promise.all([
              readBudgetReadable(publicClient, rfq.id, p.address),
              ...bids.map((b) => readPriceReadable(publicClient, rfq.id, b.index, p.address)),
            ]);
            return { label: p.label, address: p.address, budget, bids: bidFlags };
          }),
        );
        if (!cancelled) {
          setRows(next);
          setError(undefined);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [publicClient, rfq.id, rfq.buyer, rfq.revealed, winner, bids, bidKey]);

  return (
    <div className="stack-sm">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <div>
          <div className="card-title">
            Live ACL truth table <span className="tag-live">on-chain</span>
          </div>
          <div className="card-sub">
            Read from <span className="mono">isBudgetReadable</span> / <span className="mono">isPriceReadable</span>{' '}
            on-chain (<span className="mono">FHE.isAllowed</span>). No wallet can talk its way past this table.
          </div>
        </div>
      </div>

      {error ? <div className="note note-err">{error}</div> : null}

      <div className="matrix-scroll">
        <table className="matrix matrix-acl">
          <thead>
            <tr>
              <th>Wallet</th>
              <th>Budget</th>
              {bids.map((b) => (
                <th key={b.index}>
                  Bid #{b.index}
                  <div className="mono" style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}>
                    {shortAddr(b.seller)}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.address}>
                <td>
                  <div style={{ fontWeight: 600 }}>{row.label}</div>
                  <div className="mono tiny muted">{shortAddr(row.address)}</div>
                </td>
                <td>{flag(row.budget)}</td>
                {row.bids.map((v, i) => (
                  <td key={i}>{flag(v)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="matrix-foot">
        <span className="matrix-foot-code">FHE.isAllowed</span>
        <span className="yes">✓ allowed to user-decrypt</span> · <span className="no">✗ denied</span> (
        <span className="mono">NOT_ENTITLED</span>). A seller is always allowed their own bid. After reveal the winning
        price is readable only by the buyer, the winning seller and the escrow. The platform owner is allowed nothing.
      </div>
    </div>
  );
}

function flag(v: boolean | null) {
  if (v === null) return <span className="muted">…</span>;
  return v ? (
    <span className="acl-flag acl-yes" title="FHE.isAllowed == true">
      <span aria-hidden="true">✓</span> allowed
    </span>
  ) : (
    <span className="acl-flag acl-no" title="FHE.isAllowed == false">
      <span aria-hidden="true">✗</span> denied
    </span>
  );
}
