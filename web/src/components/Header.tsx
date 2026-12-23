'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { shortAddr } from '@/lib/format';
import { useWallet } from '@/lib/wallet';
import { BrandMark } from './Seal';
import { Note } from './ui';

const LINKS = [
  { href: '/buyer', num: '01', label: 'Buyer' },
  { href: '/seller', num: '02', label: 'Seller' },
  { href: '/observer', num: '03', label: 'Ledger' },
  { href: '/leak', num: '04', label: 'Leak Lens' },
];

export function Header() {
  const pathname = usePathname();
  const { account, onRightChain, connect, connecting, disconnect, switchToBsc, error, clearError } = useWallet();

  const isActive = (href: string) =>
    pathname === href || (href === '/observer' && pathname.startsWith('/rfq/'));

  return (
    <header className="site-header">
      <div className="wrap">
        <div className="header-inner">
          <Link className="brand" href="/" aria-label="Sotto home">
            <BrandMark size={32} />
            <span className="brand-text">
              <span className="brand-name">Sotto</span>
              <span className="brand-tag">sealed-bid procurement</span>
            </span>
          </Link>

          <nav className="nav" aria-label="Primary">
            {LINKS.map((l) => (
              <Link key={l.href} href={l.href} className={isActive(l.href) ? 'is-active' : undefined}>
                <span className="nav-num">{l.num}</span>
                {l.label}
              </Link>
            ))}
          </nav>

          <div className="header-right">
            {account ? (
              <>
                {onRightChain ? (
                  <span className="net-pill" title="Connected to BNB Smart Chain testnet">
                    <span className="dot" aria-hidden="true" /> chain 97
                  </span>
                ) : (
                  <button className="btn btn-sm" onClick={() => void switchToBsc()} type="button">
                    <span className="dot warn" aria-hidden="true" /> Switch to BSC testnet
                  </button>
                )}
                <button className="btn btn-sm wallet-btn" title="Disconnect" onClick={disconnect} type="button">
                  <span className="mono">{shortAddr(account)}</span>
                  <span className="wallet-x" aria-hidden="true">
                    ×
                  </span>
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
          <div className="header-error" role="alert">
            <Note tone="err">
              {error}{' '}
              <button
                type="button"
                onClick={clearError}
                aria-label="Dismiss error"
                style={{ background: 'none', border: 0, color: 'inherit', cursor: 'pointer', textDecoration: 'underline' }}
              >
                dismiss
              </button>
            </Note>
          </div>
        ) : null}
      </div>
    </header>
  );
}
