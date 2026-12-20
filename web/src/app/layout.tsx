import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/fraunces/full-italic.css';
import '@fontsource-variable/instrument-sans/wght.css';
import '@fontsource-variable/instrument-sans/wght-italic.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './globals.css';

import { Header } from '@/components/Header';
import { Providers } from '@/components/Providers';
import { BrandMark } from '@/components/Seal';
import { EXPLORER, SOTTO_ESCROW, SOTTO_RFQ } from '@/lib/chain';
import { shortAddr } from '@/lib/format';

export const metadata: Metadata = {
  title: 'Sotto | Sealed-bid procurement on BNB Chain',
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
              <div className="footer-brand">
                <BrandMark size={26} />
                <div>
                  <div className="footer-name">Sotto</div>
                  <div className="footer-line">Name your price. Not your limit.</div>
                </div>
              </div>
              <div className="footer-meta">
                <span>FHEVM 0.14.9 · BNB Smart Chain testnet · Zama × Nym</span>
                <span className="footer-links">
                  <a href={`${EXPLORER}/address/${SOTTO_RFQ}`} target="_blank" rel="noreferrer">
                    SottoRFQ {shortAddr(SOTTO_RFQ)} ↗
                  </a>
                  <a href={`${EXPLORER}/address/${SOTTO_ESCROW}`} target="_blank" rel="noreferrer">
                    SottoEscrow {shortAddr(SOTTO_ESCROW)} ↗
                  </a>
                </span>
              </div>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
