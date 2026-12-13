import { useId } from "react";

/** The PDF Studio mark: a folded page on an iris tile, with a spark. Same drawing as the app icon. */
export default function Logo({ size = 28, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  const tile = `${id}-tile`;
  const glow = `${id}-glow`;
  const page = `${id}-page`;
  const fold = `${id}-fold`;
  const spark = `${id}-spark`;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="64 64 896 896"
      role="img"
      aria-label="PDF Studio"
    >
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6E6BFF" />
          <stop offset="0.55" stopColor="#5B5BF0" />
          <stop offset="1" stopColor="#8B5CF6" />
        </linearGradient>
        <radialGradient id={glow} cx="0.28" cy="0.18" r="0.75">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.35" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={page} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#EEF0FF" />
        </linearGradient>
        <linearGradient id={fold} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#C9CCFF" />
          <stop offset="1" stopColor="#9FA4F5" />
        </linearGradient>
        <linearGradient id={spark} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFD27A" />
          <stop offset="1" stopColor="#FF9F2E" />
        </linearGradient>
      </defs>
      <rect x="64" y="64" width="896" height="896" rx="208" fill={`url(#${tile})`} />
      <rect x="64" y="64" width="896" height="896" rx="208" fill={`url(#${glow})`} />
      <rect
        x="300"
        y="250"
        width="400"
        height="520"
        rx="44"
        fill="#FFFFFF"
        opacity="0.5"
        transform="rotate(-9 512 540)"
      />
      <path
        d="M362 232 H588 L712 356 V752 Q712 792 672 792 H362 Q322 792 322 752 V272 Q322 232 362 232 Z"
        fill={`url(#${page})`}
      />
      <path d="M588 232 V316 Q588 356 628 356 H712 Z" fill={`url(#${fold})`} />
      <g fill="#5B5BF0">
        <rect x="390" y="452" width="250" height="30" rx="15" opacity="0.9" />
        <rect x="390" y="522" width="250" height="30" rx="15" opacity="0.55" />
        <rect x="390" y="592" width="160" height="30" rx="15" opacity="0.55" />
      </g>
      <g className="logo-spark" transform="translate(704 300)">
        <path
          d="M0 -118 C14 -40 40 -14 118 0 C40 14 14 40 0 118 C-14 40 -40 14 -118 0 C-40 -14 -14 -40 0 -118 Z"
          fill={`url(#${spark})`}
          stroke="#FFFFFF"
          strokeWidth="14"
          strokeLinejoin="round"
        />
        <circle cx="96" cy="-92" r="20" fill="#FFFFFF" opacity="0.95" />
      </g>
    </svg>
  );
}
