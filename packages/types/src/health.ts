export type HealthStatus = 'ok' | 'error';

export interface HealthCheckResult {
  status: HealthStatus;
  timestamp: string;
}

export interface ReadinessDependencyStatus {
  database: HealthStatus;
  redis: HealthStatus;
}

export interface ReadinessCheckResult extends HealthCheckResult {
  dependencies: ReadinessDependencyStatus;
}
