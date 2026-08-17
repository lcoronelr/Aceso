/**
 * Temporary Acceso app mark: a minimal portal/gate glyph (two posts + an
 * arch, the product's actual subject) on the navy surface used everywhere
 * else in the app, with a small emerald dot echoing the "online"/"active"
 * accent used in the guard header and status badges. Deliberately simple
 * geometry (rect/circle/path primitives, no hand-drawn illustration) so it
 * holds up at 16px favicon size as well as a 512px install icon. Replace
 * with a designed mark before a public launch — see docs/mobile-strategy.md.
 */
export function BrandMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role="img"
      aria-label="Acceso"
      className={className}
    >
      <rect width="100" height="100" rx="24" fill="#0f172a" />
      <path
        d="M 30 68 V 38 Q 30 26 42 26 H 58 Q 70 26 70 38 V 68"
        fill="none"
        stroke="#f8fafc"
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="76" cy="76" r="11" fill="#10b981" />
    </svg>
  );
}
