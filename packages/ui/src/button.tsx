import type { ButtonHTMLAttributes, ReactNode } from 'react';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger';
  children: ReactNode;
}

const VARIANT_CLASSES: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary: 'bg-slate-900 text-white hover:bg-slate-800 focus-visible:outline-slate-900',
  secondary:
    'bg-white text-slate-900 border border-slate-300 shadow-card hover:border-slate-400 hover:bg-slate-50 focus-visible:outline-slate-400',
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
    'inline-flex min-h-11 items-center justify-center rounded-control px-4 py-2 text-sm font-medium',
    'transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2',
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
