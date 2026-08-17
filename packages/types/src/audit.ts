export interface AuditEventDto {
  id: string;
  actorType: 'USER' | 'SYSTEM';
  actorName: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}
