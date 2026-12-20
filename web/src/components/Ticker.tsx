const ITEMS = [
  'Encrypted budgets',
  'Sealed bids',
  'FHE scoring on-chain',
  'Atomic escrow settlement',
  'Losing bids stay sealed',
  'The operator is blind',
  'FHEVM 0.14.9 on BNB Chain',
];

/** Full-bleed marquee band under the hero. Pure CSS loop, pauses on hover and reduced motion. */
export function Ticker() {
  const row = (hidden: boolean) => (
    <ul className="ticker-list" aria-hidden={hidden || undefined}>
      {ITEMS.map((item) => (
        <li className="ticker-item" key={item}>
          <span className="ticker-diamond" aria-hidden="true" />
          {item}
        </li>
      ))}
    </ul>
  );

  return (
    <div className="ticker" aria-label="Sotto in seven lines">
      <div className="ticker-track">
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}
