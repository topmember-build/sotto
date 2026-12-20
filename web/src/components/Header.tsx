'use client';

import Link from 'next/link';

import { useWallet } from '@/lib/wallet';
import { shortAddr } from '@/lib/format';
import { Note } from './ui';

export function Header() {
  const { account, onRightChain, connect, connecting, disconnect, switchToBsc, error, clearError } = useWallet();

  return (
    <header className="site-header">
      <div className="wrap">
        <div className="header-inner">
          <Link className="brand" href="/">
            <span className="brand-mark">S</span>
            <span>
              <span className="brand-name">Sotto</span>
              <span className="brand-tag">sealed-bid procurement</span>
            </span>
          </Link>

          <nav className="nav">
            <Link href="/buyer">Buyer</Link>
            <Link href="/seller">Seller</Link>
            <Link href="/observer">Observer</Link>
          </nav>

          <div className="header-right">
            {account ? (
              <>
                {onRightChain ? (
                  <span className="net-pill">
                    <span className="dot" /> BSC testnet
                  </span>
                ) : (
                  <button className="btn btn-sm" onClick={() => void switchToBsc()} type="button">
                    <span className="dot warn" /> Switch to BSC testnet
                  </button>
                )}
                <button
                  className="btn btn-sm"
                  title="Disconnect"
                  onClick={disconnect}
                  type="button"
                >
                  <span className="mono">{shortAddr(account)}</span>
                </button>
              </>
            ) : (
              <button className="btn btn-primary btn-sm" onClick={() => void connect()} disabled={connecting} type="button">
                {connecting ? 'Connecting…' : 'Connect wallet'}
              </button>
            )}
          </div>
        </div>
        {error ? (
          <div className="header-error" onClick={clearError} role="alert">
            <Note tone="err">{error}</Note>
          </div>
        ) : null}
      </div>
    </header>
  );
}
