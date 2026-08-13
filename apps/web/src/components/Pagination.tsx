import { Button } from '@acceso/ui';
import type { PaginationMeta } from '@acceso/types';

export interface PaginationProps {
  pagination: PaginationMeta;
  onPageChange: (page: number) => void;
  pageLabel: string;
  ofLabel: string;
  previousLabel: string;
  nextLabel: string;
}

export function Pagination({
  pagination,
  onPageChange,
  pageLabel,
  ofLabel,
  previousLabel,
  nextLabel,
}: PaginationProps) {
  if (pagination.totalPages <= 1) {
    return null;
  }

  return (
    <div className="flex items-center justify-between px-1 py-3">
      <span className="text-sm text-slate-500">
        {pageLabel} {pagination.page} {ofLabel} {pagination.totalPages}
      </span>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={pagination.page <= 1}
          onClick={() => onPageChange(pagination.page - 1)}
        >
          {previousLabel}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={pagination.page >= pagination.totalPages}
          onClick={() => onPageChange(pagination.page + 1)}
        >
          {nextLabel}
        </Button>
      </div>
    </div>
  );
}
