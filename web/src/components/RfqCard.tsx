'use client';

import Link from 'next/link';

import { fmtCountdown, fmtDate, shortAddr } from '@/lib/format';
import { FUNDING, type RfqView } from '@/lib/rfq';
import { useNow } from '@/lib/wallet';
import { PhasePill } from './PhasePill';
import { Sealed } from './ui';

export function RfqCard({ rfq, you }: { rfq: RfqView; you?: string }) {
  const now = useNow();
  const isOpen = rfq.funding === FUNDING.Funded && !rfq.closed && now < Number(rfq.deadline);
  const isEnded = rfq.funding === FUNDING.Funded && !rfq.closed && now >= Number(rfq.deadline);

  return (
    <Link href={`/rfq/${rfq.id}`} className="card flat role-card" style={{ display: 'block' }}>
      <div className="card-head">
        <div>
          <div className="card-title">RFQ #{rfq.id}</div>
          <div className="card-sub">
            buyer <span className="mono">{shortAddr(rfq.buyer)}</span> ·{' '}
            {isOpen ? (
              <>closes in {fmtCountdown(rfq.deadline, now)}</>
            ) : isEnded ? (
              <>deadline passed {fmtDate(rfq.deadline)}</>
            ) : (
              <>{fmtDate(rfq.deadline)}</>
            )}
          </div>
        </div>
        <PhasePill rfq={rfq} />
      </div>

      <div className="row" style={{ gap: 14 }}>
        <span className="tiny muted">
          bids <strong style={{ color: 'var(--text)' }}>{rfq.bidCount}</strong>/6
        </span>
        <Sealed handle={rfq.budgetHandle} label="budget" />
        {rfq.revealed && rfq.winner && rfq.winner !== '0x0000000000000000000000000000000000000000' ? (
          <span className="tiny">
            <span className="muted">winner</span>{' '}
            <span className="mono" style={{ color: 'var(--green)' }}>
              {shortAddr(rfq.winner)}
            </span>
            {you && rfq.winner.toLowerCase() === you.toLowerCase() ? (
              <span className="pill tone-green" style={{ marginLeft: 6 }}>
                you won
              </span>
            ) : null}
          </span>
        ) : null}
      </div>
    </Link>
  );
}
