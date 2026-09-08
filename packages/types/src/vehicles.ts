export interface VehicleResidentSummaryDto {
  userId: string;
  fullName: string;
  email: string;
}

export interface VehicleVisitorSummaryDto {
  visitorId: string;
  fullName: string;
}

export interface VehicleDto {
  id: string;
  organizationId: string;
  plate: string;
  description: string | null;
  residentCount: number;
  visitorCount: number;
  createdAt: string;
}

export interface VehicleDetailDto extends VehicleDto {
  residents: VehicleResidentSummaryDto[];
  visitors: VehicleVisitorSummaryDto[];
}

/** A resident's own registered vehicle — GET/POST /me/vehicles. */
export interface MyVehicleDto {
  id: string;
  plate: string;
  description: string | null;
  organizationId: string;
  organizationName: string;
  createdAt: string;
}
