'use client';

import { useParams } from 'next/navigation';

import { RfqDetail } from '@/components/RfqDetail';

export default function RfqPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params?.id);
  if (!Number.isInteger(id) || id < 0) {
    return <div className="empty">Invalid RFQ id.</div>;
  }
  return <RfqDetail id={id} />;
}
