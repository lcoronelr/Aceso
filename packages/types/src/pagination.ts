export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedDto<T> {
  data: T[];
  pagination: PaginationMeta;
}
