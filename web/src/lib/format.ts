import { formatUnits, parseUnits } from 'viem';
import { TOKEN_DECIMALS } from './chain';

/** Format 6-decimal token units for display (e.g. 45000000000n → "45,000"). */
export function fmtUnits(units: bigint): string {
  const n = Number(formatUnits(units, TOKEN_DECIMALS));
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n);
}

/** Parse a human decimal string into 6-decimal token units. Throws on bad input. */
export function parseUnits6(input: string): bigint {
  const trimmed = input.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(trimmed)) throw new Error('Enter a positive amount with at most 6 decimals');
  return parseUnits(trimmed, TOKEN_DECIMALS);
}

export function shortAddr(addr?: string): string {
  if (!addr) return '';
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function shortHash(hash?: string): string {
  if (!hash) return '';
  return `${hash.slice(0, 12)}…${hash.slice(-6)}`;
}

export function fmtDate(deadline: bigint): string {
  return new Date(Number(deadline) * 1000).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/** "2m 14s" / "45s" / "in the past" for a unix-seconds deadline. */
export function fmtCountdown(deadline: bigint, nowSec: number): string {
  const left = Number(deadline) - nowSec;
  if (left <= 0) return 'ended';
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  const s = left % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

/** Human-readable message for errors from viem, the relayer, or the FHEVM SDK. */
export function errorMessage(error: unknown): string {
  if (!error) return 'Unknown error';
  const e = error as {
    code?: string | number;
    name?: string;
    shortMessage?: string;
    message?: string;
    cause?: unknown;
  };
  const code = String(e.code ?? '');
  const details = [e.shortMessage, e.message].filter(Boolean).join(' ');
  if (/NOT_ENTITLED/i.test(details) || code === 'NOT_ENTITLED') {
    return 'The on-chain ACL does not allow this wallet to decrypt that value (NOT_ENTITLED).';
  }
  if (e.code === 4001) return 'Request rejected in your wallet.';
  if (e.code === 'ACTION_REJECTED') return 'Request rejected in your wallet.';
  const cause = e.cause as { shortMessage?: string; message?: string } | undefined;
  const causeText = cause?.shortMessage ?? cause?.message;
  const first = e.shortMessage ?? e.message ?? e.name ?? String(error);
  const text = first.split('\n')[0].slice(0, 260);
  return causeText ? `${text} — ${causeText.split('\n')[0].slice(0, 160)}` : text;
}
