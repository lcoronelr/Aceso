export interface MembershipSummaryDto {
  organizationId: string;
  organizationName: string;
  role: 'ORGANIZATION_ADMIN' | 'RESIDENT' | 'SECURITY_GUARD';
}

export interface AuthenticatedUserDto {
  id: string;
  email: string;
  fullName: string;
  platformRole: 'PLATFORM_SUPER_ADMIN' | null;
  memberships: MembershipSummaryDto[];
}

export interface LoginResponseDto {
  accessToken: string;
  accessTokenExpiresInSeconds: number;
  user: AuthenticatedUserDto;
}

export interface RefreshResponseDto {
  accessToken: string;
  accessTokenExpiresInSeconds: number;
}

export interface MemberDto {
  membershipId: string;
  userId: string;
  email: string;
  fullName: string;
  role: 'ORGANIZATION_ADMIN' | 'RESIDENT' | 'SECURITY_GUARD';
  status: 'ACTIVE' | 'DISABLED';
}

/** A valid, unused password-reset link; the email confirms which account it resets. */
export interface PasswordResetInspectResponseDto {
  email: string;
}
