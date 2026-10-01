import type { ButtonHTMLAttributes, ReactNode } from 'react';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger';
  children: ReactNode;
}

const VARIANT_CLASSES: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary: 'bg-[#0071e3] text-white shadow-sm hover:bg-[#0066cc] focus-visible:outline-blue-600',
  secondary:
    'bg-white text-slate-700 border border-slate-200 shadow-sm hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-blue-600',
  danger: 'bg-danger-600 text-white hover:bg-danger-500 focus-visible:outline-danger-600',
};

/**
 * Base button used across the Resident, Guard, and Admin portals.
 * Security screens (guard authorize/deny) intentionally reuse this same
 * component rather than a bespoke one, so focus/contrast behavior is
 * consistent everywhere it matters most.
 */
export function Button({ variant = 'primary', className, children, ...props }: ButtonProps) {
  const classes = [
    // min-h-11 (44px) meets the standard mobile touch-target minimum
    // (WCAG 2.5.5 / iOS HIG / Material) even where padding + text-sm's
    // line-height alone would fall short.
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-control px-5 py-2.5 text-sm font-semibold',
    'transition duration-150 active:scale-[0.98] motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2',
    'disabled:cursor-not-allowed disabled:opacity-50',
    VARIANT_CLASSES[variant],
    className ?? '',
  ]
    .join(' ')
    .trim();

  return (
    <button className={classes} {...props}>
      {children}
    </button>
  );
}
