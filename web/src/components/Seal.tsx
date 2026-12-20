'use client';

import { useId } from 'react';

/** Small square monogram used in the header and footer. */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 32 32" width={size} height={size}>
        <rect x="0" y="0" width="32" height="32" rx="7" fill="url(#bm-fill)" />
        <rect
          x="2.5"
          y="2.5"
          width="27"
          height="27"
          rx="5.5"
          fill="none"
          stroke="rgba(20,5,2,0.28)"
          strokeWidth="1"
          strokeDasharray="1.5 2.5"
        />
        <text
          x="16"
          y="23.5"
          textAnchor="middle"
          fontFamily="'Fraunces Variable', Georgia, serif"
          fontStyle="italic"
          fontWeight="600"
          fontSize="20"
          fill="#1c0703"
        >
          S
        </text>
        <defs>
          <linearGradient id="bm-fill" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#ff8a63" />
            <stop offset="0.5" stopColor="#ff5433" />
            <stop offset="1" stopColor="#c23014" />
          </linearGradient>
        </defs>
      </svg>
    </span>
  );
}

/** Scalloped wax seal stamped on the hero envelope and the closing panel. */
export function WaxSeal({ size = 112, spin = false }: { size?: number; spin?: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const fill = `wax-fill-${uid}`;
  const arc = `wax-arc-${uid}`;
  const shadow = `wax-shadow-${uid}`;
  // Rounded strings so server and browser emit identical attributes (Math.cos differs in the last bits).
  const bumps = Array.from({ length: 22 }, (_, i) => {
    const angle = (i / 22) * Math.PI * 2;
    return {
      cx: (60 + Math.cos(angle) * 46.5).toFixed(2),
      cy: (60 + Math.sin(angle) * 46.5).toFixed(2),
      r: (8.5 + ((i * 7) % 3) * 0.9).toFixed(2),
    };
  });

  return (
    <svg
      className={`wax-seal${spin ? ' wax-seal-spin' : ''}`}
      viewBox="0 0 120 120"
      width={size}
      height={size}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={fill} cx="34%" cy="28%" r="82%">
          <stop offset="0" stopColor="#ff9674" />
          <stop offset="0.42" stopColor="#ff5433" />
          <stop offset="1" stopColor="#96220f" />
        </radialGradient>
        <path id={arc} d="M 60,60 m -36,0 a 36,36 0 1,1 72,0 a 36,36 0 1,1 -72,0" fill="none" />
        <filter id={shadow} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="5" stdDeviation="6" floodColor="#000000" floodOpacity="0.5" />
        </filter>
      </defs>
      <g filter={`url(#${shadow})`}>
        {bumps.map((b, i) => (
          <circle key={i} cx={b.cx} cy={b.cy} r={b.r} fill={`url(#${fill})`} />
        ))}
        <circle cx="60" cy="60" r="47" fill={`url(#${fill})`} />
        <circle cx="60" cy="60" r="43" fill="none" stroke="rgba(40,8,2,0.32)" strokeWidth="1.2" />
        <circle cx="60" cy="60" r="28.5" fill="none" stroke="rgba(40,8,2,0.3)" strokeWidth="1" strokeDasharray="1.6 3" />
        <text
          fontFamily="'JetBrains Mono Variable', ui-monospace, monospace"
          fontSize="7"
          fontWeight="700"
          letterSpacing="1.35"
          fill="rgba(38,8,2,0.8)"
        >
          <textPath href={`#${arc}`} startOffset="14">
            SEALED · SOTTO · SEALED · SOTTO ·
          </textPath>
        </text>
        <text
          x="60"
          y="74.5"
          textAnchor="middle"
          fontFamily="'Fraunces Variable', Georgia, serif"
          fontStyle="italic"
          fontWeight="600"
          fontSize="43"
          fill="#260803"
        >
          S
        </text>
      </g>
    </svg>
  );
}
