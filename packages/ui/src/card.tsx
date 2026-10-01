import type { ComponentPropsWithoutRef, ElementType, ReactNode } from 'react';

type CardOwnProps<E extends ElementType> = {
  /** Element or component to render as — pass a router's Link component for a clickable card. */
  as?: E;
  children: ReactNode;
  className?: string;
};

export type CardProps<E extends ElementType> = CardOwnProps<E> &
  Omit<ComponentPropsWithoutRef<E>, keyof CardOwnProps<E>>;

const BASE = 'rounded-card border border-slate-200/70 bg-white p-6 shadow-card';

/**
 * Formalizes the dashboard summary-card pattern hand-rolled identically
 * across the Admin, Resident, and Platform portals. Framework-agnostic —
 * pass `as={Link}` (Next.js or otherwise) for a clickable card instead of
 * hardcoding a router dependency here.
 */
export function Card<E extends ElementType = 'div'>({
  as,
  children,
  className,
  ...props
}: CardProps<E>) {
  const Component = as ?? 'div';
  const classes = [
    BASE,
    as ? 'transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md' : '',
    className ?? '',
  ]
    .join(' ')
    .trim();

  return (
    <Component className={classes} {...props}>
      {children}
    </Component>
  );
}
