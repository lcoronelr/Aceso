/**
 * Acceso app mark: a minimal portal/gate glyph (two posts + an arch, the
 * product's actual subject) on the navy surface used everywhere else in the
 * app, with an emerald accent dot mapped to the shared `success` design
 * token — the same one used by the guard portal's "online"/"authorized"
 * accents and by `StatusBadge`. Deliberately simple geometry (rect/circle/
 * path primitives, no hand-drawn illustration) so it holds up at 16px
 * favicon size as well as a 512px install icon.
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
        d="M 28 68 V 37 Q 28 24 41 24 H 59 Q 72 24 72 37 V 68"
        fill="none"
        stroke="#f8fafc"
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="76" cy="76" r="11" className="fill-success-500" />
    </svg>
  );
}
