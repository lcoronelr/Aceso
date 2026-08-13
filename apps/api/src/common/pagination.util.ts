import type { PaginationMeta } from '@acceso/types';

export function buildPaginationMeta(page: number, limit: number, total: number): PaginationMeta {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

export function paginationSkip(page: number, limit: number): number {
  return (page - 1) * limit;
}
