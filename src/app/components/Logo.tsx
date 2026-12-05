/** MapScope mark: a miniature textbook memory column (stack, free, heap, bss, data, text). */
export function Logo({ size = 20 }: { size?: number }) {
  return (
    <svg width={size * 0.6} height={size} viewBox="0 0 24 40" aria-hidden="true">
      <rect x="1.25" y="1.25" width="21.5" height="37.5" rx="4.5" fill="var(--kind-free)" stroke="var(--kind-outline)" strokeWidth="2.5" />
      <clipPath id="mapscope-logo-clip">
        <rect x="2.5" y="2.5" width="19" height="35" rx="3.25" />
      </clipPath>
      <g clipPath="url(#mapscope-logo-clip)">
        <rect x="0" y="0" width="24" height="9" fill="var(--kind-stack)" />
        <rect x="0" y="17" width="24" height="5" fill="var(--kind-heap)" />
        <rect x="0" y="22" width="24" height="5" fill="var(--kind-bss)" />
        <rect x="0" y="27" width="24" height="5" fill="var(--kind-data)" />
        <rect x="0" y="32" width="24" height="8" fill="var(--kind-code)" />
      </g>
      <path d="M3 9.5h18M3 16.5h18" stroke="var(--kind-outline)" strokeWidth="1" strokeDasharray="2 1.6" opacity="0.7" />
    </svg>
  )
}
