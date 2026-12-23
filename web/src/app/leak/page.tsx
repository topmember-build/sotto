import Link from 'next/link';
import type { ReactNode } from 'react';
import { formatUnits } from 'viem';

import { AddressLink, Card, Sealed, TxLink } from '@/components/ui';
import { shortAddr } from '@/lib/format';
import leak from '@/data/leak-lens.json';

const REPORT_URL = 'https://github.com/topmember-build/sotto/blob/main/evidence/leak-lens/report.md';

function fmt(units: string): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(Number(formatUnits(BigInt(units), 6)));
}

function Leaked({ children }: { children: ReactNode }) {
  return <span className="verdict verdict-yes">{children}</span>;
}

function Hidden({ note = 'not recoverable' }: { note?: string }) {
  return (
    <span className="verdict verdict-no">
      <span aria-hidden="true">✗</span>
      <span className="verdict-note">{note}</span>
    </span>
  );
}

export default function LeakPage() {
  const b = leak.baseline.recovered;
  const s = leak.sotto.public;
  const generated = new Date(leak.generatedAt).toUTCString();

  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="page-hero">
        <div className="eyebrow">Leak Lens · NaiveRFQ vs Sotto</div>
        <h1 className="page-title">
          A public auction leaks everything. <em>Sotto leaks nothing.</em>
        </h1>
        <p className="lead">
          The same three-bid auction ran twice on BSC testnet: once on a deliberately public baseline and once on
          Sotto. From the baseline&apos;s logs alone, a script reconstructs the budget, both weights, every bid and the
          winning price. From Sotto&apos;s public state the same lens recovers handles, a funding bit and the winner
          index. No numbers.
        </p>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
          <a className="btn btn-primary" href={REPORT_URL} target="_blank" rel="noreferrer">
            Read the evidence report <span className="btn-arrow" aria-hidden="true">↗</span>
          </a>
          <Link className="btn" href="/observer">
            Open the Sotto ledger
          </Link>
          <Link className="btn btn-ghost" href="/rfq/0">
            Open Sotto RFQ #0
          </Link>
        </div>
        <div className="hint" style={{ marginTop: 10 }}>
          Generated {generated} on BSC testnet (chain 97) by <span className="mono">npm run leak-lens</span>.
        </div>
      </div>

      <div className="grid">
        <div className="card flat stat-card">
          <div className="stat-index">01</div>
          <div className="stat">
            {leak.baseline.secretValuesRecovered} / {leak.baseline.secretValuesTotal}
          </div>
          <div className="stat-label">secret values reconstructed from NaiveRFQ logs</div>
        </div>
        <div className="card flat stat-card">
          <div className="stat-index">02</div>
          <div className="stat">
            {leak.sotto.secretValuesRecovered} / {leak.sotto.secretValuesTotal}
          </div>
          <div className="stat-label">secret values recoverable from Sotto public state</div>
        </div>
        <div className="card flat stat-card">
          <div className="stat-index">03</div>
          <div className="stat">2</div>
          <div className="stat-label">public values by design: funding bit and winner index</div>
        </div>
      </div>

      <Card className="matrix-card">
        <div className="card-head">
          <div>
            <div className="card-title">The same auction, two chains of evidence</div>
            <div className="card-sub">
              Budget 45,000; weights 60/40; bids A 42,000 / 20 d, B 44,000 / 5 d, C 40,000 / 30 d. NaiveRFQ is a
              deliberately public baseline; Sotto is the hardened deployment, RFQ #0.
            </div>
          </div>
        </div>
        <div className="matrix-scroll">
          <table className="matrix">
            <thead>
              <tr>
                <th>Secret value</th>
                <th>NaiveRFQ from public logs</th>
                <th>Sotto from public state</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Buyer budget</td>
                <td>
                  <Leaked>${fmt(b.budget)}</Leaked>
                </td>
                <td>
                  <Hidden />
                </td>
              </tr>
              <tr>
                <td>Weight for price</td>
                <td>
                  <Leaked>{b.wPrice}</Leaked>
                </td>
                <td>
                  <Hidden />
                </td>
              </tr>
              <tr>
                <td>Weight for speed</td>
                <td>
                  <Leaked>{b.wSpeed}</Leaked>
                </td>
                <td>
                  <Hidden />
                </td>
              </tr>
              {b.bids.map((bid) => (
                <tr key={bid.idx}>
                  <td>
                    Bid {String.fromCharCode(65 + bid.idx)} price / delivery days
                  </td>
                  <td>
                    <Leaked>
                      ${fmt(bid.price)} / {bid.deliveryDays} d
                    </Leaked>
                  </td>
                  <td>
                    <Hidden />
                  </td>
                </tr>
              ))}
              <tr>
                <td>Winning price</td>
                <td>
                  <Leaked>${fmt(b.winningPrice)}</Leaked>
                </td>
                <td>
                  <Hidden />
                </td>
              </tr>
              <tr>
                <td>
                  <strong>Secret values recovered</strong>
                </td>
                <td>
                  <Leaked>
                    <strong>
                      {leak.baseline.secretValuesRecovered} of {leak.baseline.secretValuesTotal}
                    </strong>
                  </Leaked>
                </td>
                <td>
                  <Hidden note={`${leak.sotto.secretValuesRecovered} of ${leak.sotto.secretValuesTotal}`} />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="matrix-foot">
          <span className="matrix-foot-code">leak-lens.mjs</span>
          NaiveRFQ stores and emits plaintext by design. Sotto stores ciphertext handles and makes only two values
          publicly decryptable per RFQ: one funding bit and the winner index. The owner is denied both.
        </div>
      </Card>

      <div className="grid-2">
        <Card className="flat">
          <div className="card-title">What NaiveRFQ leaks from logs alone</div>
          <div className="stack-sm small" style={{ marginTop: 12 }}>
            <div>
              Budget <strong>${fmt(b.budget)}</strong> and weights <strong>{b.wPrice}</strong> for price,{' '}
              <strong>{b.wSpeed}</strong> for speed.
            </div>
            {b.bids.map((bid) => (
              <div key={bid.idx}>
                Bid #{bid.idx}: <span className="mono">{shortAddr(bid.seller)}</span> offered{' '}
                <strong>${fmt(bid.price)}</strong> in <strong>{bid.deliveryDays} days</strong>.
              </div>
            ))}
            <div>
              Winner <strong>#{b.winnerIndex}</strong> <span className="mono">{shortAddr(b.winner)}</span> at{' '}
              <strong>${fmt(b.winningPrice)}</strong>.
            </div>
            <div className="hint">
              Baseline contract <AddressLink address={leak.baseline.contract} /> · deploy{' '}
              <TxLink hash={leak.baseline.deployTx ?? undefined} /> · create <TxLink hash={leak.baseline.createTx} /> ·{' '}
              close <TxLink hash={leak.baseline.closeTx} />
            </div>
          </div>
        </Card>

        <Card className="flat">
          <div className="card-title">What Sotto shows</div>
          <div className="stack-sm small" style={{ marginTop: 12 }}>
            <div>
              Public by design: buyer <AddressLink address={s.buyer} />, {s.bidCount} seller addresses, funding bit{' '}
              <strong>funded</strong>, winner index <strong>#{s.winnerIndex}</strong> at <AddressLink address={s.winner} />
              .
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <span className="label">Budget</span>
              <Sealed handle={s.budgetHandle} />
              <span className="label">Weights</span>
              <Sealed handle={s.wPriceHandle} />
              <Sealed handle={s.wSpeedHandle} />
            </div>
            {s.bids.map((bid) => (
              <div className="row" key={bid.idx} style={{ gap: 8, flexWrap: 'wrap' }}>
                <span className="label">Bid #{bid.idx}</span>
                <Sealed handle={bid.priceHandle} />
                <Sealed handle={bid.deliveryDaysHandle} />
                <span className="mono hint">{shortAddr(bid.seller)}</span>
              </div>
            ))}
            <div className="hint">
              Handles are opaque without KMS decryption rights. The ACL on chain denies the owner, losing sellers and
              strangers. Run <span className="mono">npm run judge</span> to check the live ACL truth table.
            </div>
          </div>
        </Card>
      </div>

      <Card className="flat">
        <div className="card-title">Run it yourself</div>
        <div className="stack-sm small" style={{ marginTop: 12 }}>
          <div>
            <span className="mono">npm run leak-lens</span> deploys a fresh NaiveRFQ baseline, runs the same auction,
            and writes <span className="mono">evidence/leak-lens/report.md</span> and this page&apos;s data.
          </div>
          <div>
            <span className="mono">npm run judge</span> checks the live Sotto deployment with no wallet: 50 of 50
            checks, including the ACL truth table.
          </div>
          <div className="hint">NaiveRFQ exists only to make the leak visible. It is not part of Sotto.</div>
        </div>
      </Card>
    </div>
  );
}
