'use client';

import Link from 'next/link';

import { useRfqList } from '@/lib/hooks';
import { RfqCard } from './RfqCard';
import { Note, Spinner } from './ui';

/** Landing-page strip: the most recent RFQs read live from BSC testnet. No wallet needed. */
export function LiveRfqs() {
  const { data, loading, error } = useRfqList(8000);

  return (
    <div className="stack-sm">
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <div className="kicker">04 / On the chain right now</div>
          <h2>Live on BSC testnet</h2>
          <p className="section-note">
            Straight from SottoRFQ. No indexer, no database, no wallet. Every card is a real lot with real ciphertext
            handles.
          </p>
        </div>
        <Link className="btn btn-sm" href="/observer">
          Open the ledger <span className="btn-arrow" aria-hidden="true">→</span>
        </Link>
      </div>

      {error ? <Note tone="err">{error}</Note> : null}

      {loading && !data.length ? (
        <div className="empty row" style={{ justifyContent: 'center' }}>
          <Spinner /> Reading SottoRFQ…
        </div>
      ) : data.length === 0 ? (
        <div className="empty">No RFQs yet. Be the first buyer.</div>
      ) : (
        <div className="grid">
          {data.slice(0, 3).map((rfq) => (
            <RfqCard key={rfq.id} rfq={rfq} />
          ))}
        </div>
      )}
    </div>
  );
}
