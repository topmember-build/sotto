'use client';

import { useCallback, useEffect, useState } from 'react';

import { errorMessage } from './format';
import {
  listRfqs,
  readBids,
  readDeposit,
  readRfq,
  type BidView,
  type DepositView,
  type RfqView,
} from './rfq';
import { useWallet } from './wallet';

export type RfqDetailData = {
  rfq: RfqView;
  bids: BidView[];
  deposit?: DepositView;
};

/** All RFQs, newest first, refreshed on an interval. Works without a wallet. */
export function useRfqList(pollMs = 8000) {
  const { publicClient } = useWallet();
  const [data, setData] = useState<RfqView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const next = await listRfqs(publicClient);
        if (!cancelled) {
          setData(next);
          setError(undefined);
        }
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    const timer = window.setInterval(run, pollMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [publicClient, pollMs, tick]);

  return { data, loading, error, refresh };
}

/** One RFQ with its bids and escrow deposit, refreshed on an interval. Works without a wallet. */
export function useRfqDetail(id: number | undefined, pollMs = 5000) {
  const { publicClient } = useWallet();
  const [data, setData] = useState<RfqDetailData>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  // Never show the previous RFQ's snapshot under a new id.
  useEffect(() => {
    setData(undefined);
    setError(undefined);
    setLoading(true);
  }, [id]);

  useEffect(() => {
    if (id === undefined || Number.isNaN(id)) return;
    let cancelled = false;
    const run = async () => {
      try {
        const rfq = await readRfq(publicClient, id);
        const [bids, deposit] = await Promise.all([
          readBids(publicClient, rfq).catch(() => [] as BidView[]),
          readDeposit(publicClient, id).catch(() => undefined),
        ]);
        if (!cancelled) {
          setData({ rfq, bids, deposit });
          setError(undefined);
        }
      } catch (e) {
        // Keep the last good snapshot on a transient RPC hiccup; the page shows the error as a banner.
        if (!cancelled) setError(errorMessage(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    const timer = window.setInterval(run, pollMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [publicClient, pollMs, tick, id]);

  return { data, loading, error, refresh };
}
