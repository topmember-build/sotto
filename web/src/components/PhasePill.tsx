'use client';

import { rfqPhase, type RfqView } from '@/lib/rfq';
import { useNow } from '@/lib/wallet';
import { Pill } from './ui';

export function PhasePill({ rfq }: { rfq: RfqView }) {
  const now = useNow();
  const phase = rfqPhase(rfq, now);
  return <Pill tone={phase.tone}>{phase.label}</Pill>;
}
