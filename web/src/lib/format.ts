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

const RELAYER_FETCH_FAILURE = /Fetch https:\/\/relayer\.testnet\.zama\.org\/\S+ failed!/;
const RELAYER_HTTP_TRANSIENT = /^HTTP error! status: (?:429|5\d\d) on https:\/\/relayer\.testnet\.zama\.org\//;

/**
 * A short description of a temporary Zama-relayer failure in an error's cause chain, if any:
 * a dropped connection, a 429/5xx response, or an unparseable edge response. Auth errors,
 * other 4xx responses and on-chain ACL refusals are not retried.
 */
export function relayerTransientFailure(error: unknown): string | undefined {
  let cur: unknown = error;
  const seen = new Set<unknown>();
  for (let depth = 0; cur && depth < 8 && !seen.has(cur); depth++) {
    seen.add(cur);
    if (typeof cur === 'string') {
      const match = RELAYER_FETCH_FAILURE.exec(cur);
      if (match) return match[0];
      if (RELAYER_HTTP_TRANSIENT.test(cur)) return cur.split('\n')[0].slice(0, 160);
      break;
    }
    if (typeof cur !== 'object') break;
    const e = cur as { name?: unknown; message?: unknown; cause?: unknown };
    const msg = typeof e.message === 'string' ? e.message : undefined;
    if (msg) {
      const match = RELAYER_FETCH_FAILURE.exec(msg);
      if (match) return match[0];
      if (RELAYER_HTTP_TRANSIENT.test(msg)) return msg.split('\n')[0].slice(0, 160);
    }
    if (
      e.name === 'RelayerFetchError' &&
      msg !== undefined &&
      (/^Fetch .+ failed!$/.test(msg) || msg === 'JSON parsing failed.')
    ) {
      return msg;
    }
    cur = e.cause;
  }
  return undefined;
}

export function isTransientRelayerError(error: unknown): boolean {
  return relayerTransientFailure(error) !== undefined;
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
  const relayerFailure = relayerTransientFailure(error);
  if (relayerFailure) {
    return `Zama's testnet relayer is unavailable or could not be reached (${relayerFailure}). It was retried automatically and nothing was sent on-chain; this is usually a brief relayer or network outage. Wait a few seconds and try again.`;
  }
  const cause = e.cause as { shortMessage?: string; message?: string } | undefined;
  const causeText = cause?.shortMessage ?? cause?.message;
  const first = e.shortMessage ?? e.message ?? e.name ?? String(error);
  const text = first.split('\n')[0].slice(0, 260);
  return causeText ? `${text} (${causeText.split('\n')[0].slice(0, 160)})` : text;
}
