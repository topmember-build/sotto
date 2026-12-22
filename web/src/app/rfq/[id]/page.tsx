'use client';

import { useParams } from 'next/navigation';

import { RfqDetail } from '@/components/RfqDetail';

export default function RfqPage() {
  const params = useParams<{ id: string }>();
  const raw = typeof params?.id === 'string' ? params.id : '';
  if (!/^\d+$/.test(raw)) {
    return <div className="empty">Invalid RFQ id.</div>;
  }
  const id = Number(raw);
  if (!Number.isSafeInteger(id)) {
    return <div className="empty">Invalid RFQ id.</div>;
  }
  // key={id}: remount on navigation so per-RFQ state (decrypted values, notices, inputs) never leaks across lots.
  return <RfqDetail key={id} id={id} />;
}
