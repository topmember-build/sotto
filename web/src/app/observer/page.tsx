'use client';

import Link from 'next/link';

import { PhasePill } from '@/components/PhasePill';
import { Card, Note, Sealed, Spinner } from '@/components/ui';
import { OWNER, SOTTO_ESCROW, SOTTO_RFQ } from '@/lib/chain';
import { fmtDate, shortAddr } from '@/lib/format';
import { useRfqList } from '@/lib/hooks';
import { FUNDING, NO_WINNER, rfqPhase } from '@/lib/rfq';
import { useNow } from '@/lib/wallet';

export default function ObserverPage() {
  const { data, loading, error } = useRfqList(8000);
  const now = useNow(2000);

  const totalBids = data.reduce((n, r) => n + r.bidCount, 0);
  const settled = data.filter((r) => r.revealed).length;
  const funded = data.filter((r) => r.funding === FUNDING.Funded).length;

  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="page-hero">
        <div className="eyebrow">Observer · the public ledger</div>
        <h1 className="page-title">
          See everything the chain sees. <em>And only that.</em>
        </h1>
        <p className="lead">
          No wallet needed. Every RFQ below is read straight from <span className="mono">SottoRFQ</span> on BSC
          testnet. Budgets, weights and bids are ciphertext handles. The only plaintext facts ever published are one
          funding bit and, after the reveal, the winner index.
        </p>
      </div>

      {error ? <Note tone="err">{error}</Note> : null}

      <div className="grid">
        <div className="card flat stat-card">
          <div className="stat-index">01</div>
          <div className="stat">{data.length}</div>
          <div className="stat-label">RFQs posted</div>
        </div>
        <div className="card flat stat-card">
          <div className="stat-index">02</div>
          <div className="stat">{totalBids}</div>
          <div className="stat-label">sealed bids stored</div>
        </div>
        <div className="card flat stat-card">
          <div className="stat-index">03</div>
          <div className="stat">
            {funded} <span className="stat-sep">/</span> {settled}
          </div>
          <div className="stat-label">funded / settled</div>
        </div>
      </div>

      <Card>
        <div className="card-head">
          <div>
            <div className="card-title">All RFQs</div>
            <div className="card-sub">
              Click any row to open the full record, the live ACL truth table and a decryption attempt you can make
              yourself.
            </div>
          </div>
        </div>

        {loading && !data.length ? (
          <div className="empty row" style={{ justifyContent: 'center' }}>
            <Spinner /> Reading SottoRFQ…
          </div>
        ) : data.length === 0 ? (
          <div className="empty">No RFQs yet.</div>
        ) : (
          <div className="matrix-scroll">
            <table className="matrix matrix-ledger">
              <thead>
                <tr>
                  <th>RFQ</th>
                  <th>Buyer</th>
                  <th>State</th>
                  <th>Bids</th>
                  <th>Sealed budget</th>
                  <th>Funding bit</th>
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {data.map((r) => {
                  const phase = rfqPhase(r, now);
                  return (
                    <tr key={r.id}>
                      <td data-label="RFQ">
                        <Link href={`/rfq/${r.id}`} className="ledger-link">
                          #{String(r.id).padStart(2, '0')} <span aria-hidden="true">→</span>
                        </Link>
                        <div className="hint">
                          {phase.key === 'open' ? `ends ${fmtDate(r.deadline)}` : `deadline ${fmtDate(r.deadline)}`}
                        </div>
                      </td>
                      <td className="mono" data-label="Buyer">{shortAddr(r.buyer)}</td>
                      <td data-label="State">
                        <PhasePill rfq={r} />
                      </td>
                      <td data-label="Bids">
                        <span className="mono">
                          {r.bidCount}/{6}
                        </span>
                        {r.revealed && r.winnerIndex !== NO_WINNER ? (
                          <div className="hint">winner bid #{r.winnerIndex}</div>
                        ) : null}
                      </td>
                      <td data-label="Sealed budget">
                        <Sealed handle={r.budgetHandle} />
                      </td>
                      <td data-label="Funding bit">
                        {r.funding === FUNDING.Pending ? (
                          <span className="muted tiny">pending</span>
                        ) : r.funding === FUNDING.Funded ? (
                          <span className="pill tone-green">true</span>
                        ) : (
                          <span className="pill tone-red">false</span>
                        )}
                      </td>
                      <td data-label="Outcome">
                        {r.revealed ? (
                          r.winner && r.winner !== '0x0000000000000000000000000000000000000000' ? (
                            <span>
                              <span className="mono">{shortAddr(r.winner)}</span>
                              <div className="hint">paid from escrow</div>
                            </span>
                          ) : (
                            <span className="muted">no winner · refunded</span>
                          )
                        ) : (
                          <span className="muted">·</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid-2">
        <Card className="flat">
          <div className="card-title">The whole public transcript</div>
          <div className="stack-sm small" style={{ marginTop: 12 }}>
            <div>
              <span className="yes">1.</span> <strong>Funding bit</strong>: one <span className="mono">ebool</span> per
              RFQ, KMS-attested. True opens bidding; false kills the RFQ without moving funds.
            </div>
            <div>
              <span className="yes">2.</span> <strong>Winner index</strong>: one <span className="mono">euint8</span>{' '}
              after <span className="mono">close()</span>, KMS-signed and verified on-chain by{' '}
              <span className="mono">finalizeReveal()</span>.
            </div>
            <div>
              <span className="no">Never public:</span> budget, scoring weights, any bid price or delivery time, the
              winning amount.
            </div>
          </div>
        </Card>
        <Card className="flat">
          <div className="card-title">The operator&apos;s view</div>
          <div className="stack-sm small" style={{ marginTop: 12 }}>
            <div>
              Owner wallet: <span className="mono break">{OWNER}</span>
            </div>
            <div>
              It can push <span className="mono">close()</span> and <span className="mono">finalizeReveal()</span>{' '}
              forward like any other address, and that is all. It cannot pause, upgrade, withdraw or decrypt anything.
            </div>
            <div className="hint">
              Open any RFQ to see the owner row in the live ACL matrix: denied on the budget and denied on every bid.
            </div>
            <div className="row" style={{ marginTop: 4 }}>
              <span className="chip">RFQ {shortAddr(SOTTO_RFQ)}</span>
              <span className="chip">escrow {shortAddr(SOTTO_ESCROW)}</span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
