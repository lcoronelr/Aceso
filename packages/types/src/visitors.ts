import type { AccessEventDto } from './security.js';

export interface VisitorDto {
  id: string;
  fullName: string;
  phone: string | null;
  status: 'ACTIVE' | 'BLOCKED' | 'ARCHIVED';
  createdAt: string;
}

export interface VisitorDetailDto extends VisitorDto {
  /** Most recent access events for this visitor, newest first — context for the block/unblock decision. */
  recentEvents: AccessEventDto[];
}
