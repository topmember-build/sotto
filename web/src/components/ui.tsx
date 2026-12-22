import type { ReactNode } from 'react';

import { EXPLORER } from '@/lib/chain';
import { shortAddr, shortHash } from '@/lib/format';
import type { Tone } from '@/lib/rfq';

export function Pill({ tone = 'muted', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`pill tone-${tone}`}>{children}</span>;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`}>{children}</div>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="hint">{hint}</span> : null}
    </label>
  );
}

export function Note({ tone = 'info', children }: { tone?: 'info' | 'ok' | 'err' | 'warn'; children: ReactNode }) {
  return (
    <div className={`note note-${tone}`} role={tone === 'err' ? 'alert' : undefined}>
      {children}
    </div>
  );
}

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

export function Sealed({ handle, label }: { handle?: string; label?: string }) {
  if (!handle || /^0x0{64}$/i.test(handle)) return <span className="chip chip-empty">not set</span>;
  return (
    <span className="sealed" title={handle}>
      <span className="sealed-dots" aria-hidden="true">
        •••
      </span>
      <span className="sealed-hash">
        {label ? `${label} ` : ''}
        {shortHash(handle)}
      </span>
    </span>
  );
}

export function AddressLink({ address, label }: { address?: string; label?: string }) {
  if (!address) return <span className="muted">not set</span>;
  return (
    <a className="mono small" href={`${EXPLORER}/address/${address}`} target="_blank" rel="noreferrer">
      {label ?? shortAddr(address)} ↗
    </a>
  );
}

export function TxLink({ hash }: { hash?: string }) {
  if (!hash) return null;
  return (
    <a className="mono tiny" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">
      {shortHash(hash)} ↗
    </a>
  );
}

export function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div>
      <div className="stat">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}
