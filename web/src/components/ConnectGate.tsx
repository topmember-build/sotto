'use client';

import type { ReactNode } from 'react';

import { useWallet } from '@/lib/wallet';
import { Card, Note, Spinner } from './ui';

export function ConnectGate({ what, children }: { what: string; children: ReactNode }) {
  const { account, onRightChain, connect, connecting, switchToBsc, hasWallet, error } = useWallet();

  if (!account) {
    return (
      <Card>
        <div className="card-head">
          <div>
            <div className="card-title">Connect a wallet to {what}</div>
            <div className="card-sub">Any EIP-1193 wallet on BNB Smart Chain testnet. No account, no email.</div>
          </div>
        </div>
        <div className="row">
          <button className="btn btn-primary" onClick={() => void connect()} disabled={connecting} type="button">
            {connecting ? <Spinner /> : null}
            {connecting ? 'Connecting…' : 'Connect wallet'}
          </button>
          {!hasWallet ? <span className="hint">No injected wallet detected — install MetaMask or another BSC wallet.</span> : null}
        </div>
        {error ? <div style={{ marginTop: 14 }}><Note tone="err">{error}</Note></div> : null}
      </Card>
    );
  }

  if (!onRightChain) {
    return (
      <Card>
        <div className="card-title">Wrong network</div>
        <div className="card-sub">Sotto runs on BNB Smart Chain testnet (chain 97).</div>
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn btn-primary" onClick={() => void switchToBsc()} type="button">
            Switch to BSC testnet
          </button>
        </div>
      </Card>
    );
  }

  return <>{children}</>;
}
