import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { Header } from '@/components/Header';
import { Providers } from '@/components/Providers';
import { EXPLORER, SOTTO_ESCROW, SOTTO_RFQ } from '@/lib/chain';
import { shortAddr } from '@/lib/format';

import './globals.css';

export const metadata: Metadata = {
  title: 'Sotto — sealed-bid procurement on BNB Chain',
  description:
    'Name your price. Not your limit. Encrypted budgets, encrypted bids, FHEVM scoring and atomic escrow settlement on BNB Smart Chain. Losing bids never decrypt.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <Header />
          <main className="main">
            <div className="wrap">{children}</div>
          </main>
          <footer>
            <div className="wrap footer">
              <div>
                <strong style={{ color: 'var(--muted)' }}>Sotto</strong> — sealed-bid procurement · FHEVM 0.14.9 on
                BNB Smart Chain testnet · built for the BNB Privacy Hackathon
              </div>
              <div className="row" style={{ gap: 14 }}>
                <a href={`${EXPLORER}/address/${SOTTO_RFQ}`} target="_blank" rel="noreferrer">
                  SottoRFQ {shortAddr(SOTTO_RFQ)} ↗
                </a>
                <a href={`${EXPLORER}/address/${SOTTO_ESCROW}`} target="_blank" rel="noreferrer">
                  SottoEscrow {shortAddr(SOTTO_ESCROW)} ↗
                </a>
              </div>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
