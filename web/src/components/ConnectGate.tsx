'use client';

import type { ReactNode } from 'react';

import { useWallet } from '@/lib/wallet';
import { Card, Note, Spinner } from './ui';

export function ConnectGate({ what, children }: { what: string; children: ReactNode }) {
  const { account, onRightChain, connect, connecting, switchToBsc, hasWallet, error } = useWallet();

  if (!account) {
    return (
      <Card className="gate-card">
        <div className="gate-code">wallet required</div>
        <div className="card-head">
          <div>
            <div className="gate-title">Connect a wallet to {what}</div>
            <div className="card-sub">Any EIP-1193 wallet on BNB Smart Chain testnet. No account, no email, no server session.</div>
          </div>
        </div>
        <div className="row">
          <button className="btn btn-primary" onClick={() => void connect()} disabled={connecting} type="button">
            {connecting ? <Spinner /> : null}
            {connecting ? 'Connecting…' : 'Connect wallet'}
          </button>
          {!hasWallet ? (
            <span className="hint">No injected wallet detected. Install MetaMask or another BSC wallet and reload.</span>
          ) : null}
        </div>
        {error ? (
          <div style={{ marginTop: 14 }}>
            <Note tone="err">{error}</Note>
          </div>
        ) : null}
      </Card>
    );
  }

  if (!onRightChain) {
    return (
      <Card className="gate-card">
        <div className="gate-code">wrong network</div>
        <div className="gate-title">Switch to BNB Smart Chain testnet</div>
        <div className="card-sub">Sotto runs on chain 97. One click in your wallet and the console unlocks.</div>
        <div className="row" style={{ marginTop: 16 }}>
          <button className="btn btn-primary" onClick={() => void switchToBsc()} type="button">
            Switch to BSC testnet
          </button>
        </div>
      </Card>
    );
  }

  return <>{children}</>;
}
