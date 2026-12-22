'use client';

import { useCallback, useRef, useState, type CSSProperties, type PointerEvent } from 'react';

import { shortAddr } from '@/lib/format';
import { useRfqList } from '@/lib/hooks';
import { FUNDING, rfqPhase } from '@/lib/rfq';
import { useNow } from '@/lib/wallet';
import { PhasePill } from './PhasePill';
import { WaxSeal } from './Seal';

const ZERO_HANDLE = `0x${'0'.repeat(64)}`;

function frag(handle?: string) {
  if (!handle || handle === ZERO_HANDLE) return '0x····';
  return `${handle.slice(0, 10)}…${handle.slice(-4)}`;
}

function Redact({ widths }: { widths: string[] }) {
  return (
    <span className="redact" aria-hidden="true">
      {widths.map((w, i) => (
        <i key={i} style={{ width: w, animationDelay: `${i * 0.35}s` }} />
      ))}
    </span>
  );
}

/**
 * The hero artifact: a live view of the newest RFQ as the public sees it.
 * Everything on the card is a real ciphertext handle read from SottoRFQ.
 * The response panel is an illustration of what the relayer returns without an ACL right;
 * the real call is made from a wallet on any RFQ page.
 */
export function HeroEnvelope() {
  const { data } = useRfqList(15000);
  const now = useNow(5000);
  const rfq = data[0];
  const wrapRef = useRef<HTMLDivElement>(null);
  const [denied, setDenied] = useState(false);
  const [shake, setShake] = useState(0);

  const onPointerMove = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--px', `${((e.clientX - rect.left) / rect.width) * 100}%`);
    el.style.setProperty('--py', `${((e.clientY - rect.top) / rect.height) * 100}%`);
  }, []);

  const onTry = () => {
    if (denied) {
      setDenied(false);
      return;
    }
    setDenied(true);
    setShake((n) => n + 1);
    window.setTimeout(() => setDenied(false), 6000);
  };

  const budget = rfq?.budgetHandle ?? ZERO_HANDLE;
  const weights = rfq?.wPriceHandle ?? ZERO_HANDLE;
  const phase = rfq ? rfqPhase(rfq, now) : undefined;
  const cipher = `${budget} ${weights}`.replace(/0x/g, '');

  return (
    <div className="envelope-wrap" ref={wrapRef} onPointerMove={onPointerMove}>
      <div className={`envelope${shake ? ' is-shaking' : ''}`} key={shake}>
        <WaxSeal size={112} />
        <div className="env-top">
          <span className="env-kicker">Public view · BSC testnet</span>
          <span className="env-live">
            <i className="dot" aria-hidden="true" /> {rfq ? 'live from chain' : 'reading chain'}
          </span>
        </div>

        <div className="env-lot">
          <span className="env-lot-label">Lot</span>
          <span className="env-lot-id">{rfq ? `#${String(rfq.id).padStart(2, '0')}` : '#--'}</span>
          {rfq ? (
            <span className="env-lot-meta">
              buyer <span className="mono">{shortAddr(rfq.buyer)}</span>
            </span>
          ) : (
            <span className="env-lot-meta">no RFQ loaded yet</span>
          )}
        </div>

        <div className="env-rows">
          <div className="env-row">
            <span className="env-label">Budget</span>
            <Redact widths={['68%', '46%', '58%']} />
            <span className="env-frag">{frag(budget)}</span>
          </div>
          <div className="env-row">
            <span className="env-label">Weights</span>
            <Redact widths={['52%', '72%']} />
            <span className="env-frag">{frag(weights)}</span>
          </div>
          <div className="env-row">
            <span className="env-label">Sealed bids</span>
            <span className="env-count">
              {rfq ? `${rfq.bidCount} / 6` : '0 / 6'}
              <span className="env-count-note">price + days, both encrypted</span>
            </span>
            <span className="env-frag">{rfq && rfq.bidCount > 0 ? '•••' : '0x····'}</span>
          </div>
        </div>

        <div className="env-cipher" aria-hidden="true">
          <span className="env-cipher-track">
            {cipher} · {cipher} · {cipher} ·
          </span>
        </div>

        <div className="env-foot">
          <div className="env-foot-left">
            <span className="env-label">Public facts</span>
            <div className="row" style={{ gap: 8, marginTop: 6 }}>
              {phase ? <PhasePill rfq={rfq} /> : <span className="pill tone-muted">reading chain</span>}
              {rfq?.funding === FUNDING.Funded ? <span className="pill tone-mint">funded = true</span> : null}
            </div>
          </div>
          <button className="env-try" type="button" onClick={onTry}>
            {denied ? 'Hide the response' : 'See what the ACL returns'} <span aria-hidden="true">→</span>
          </button>
        </div>

        {denied ? (
          <div className="env-denied" role="status">
            <span className="env-denied-code">NOT_ENTITLED</span>
            <span className="env-denied-text">
              What the Zama relayer returns to any wallet without an ACL right. Budget, weights and bids stay
              ciphertexts. Connect a wallet on an RFQ page to make the real call.
            </span>
          </div>
        ) : null}
      </div>
      <div className="envelope-caption">
        <span style={{ '--c': 'var(--mint)' } as CSSProperties}>▸ what the chain stores</span>
        <span>▸ every number above is a handle, not a value</span>
      </div>
    </div>
  );
}
