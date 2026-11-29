import type { RoleName } from "../generated/prisma/enums";
import { forbidden } from "../utils/http";

export type Capability =
  | "inventory:read" | "inventory:write" | "inventory:adjust" | "inventory:transfer" | "inventory:wastage" | "inventory:import"
  | "products:write" | "facilities:manage" | "users:manage"
  | "procurement:read" | "procurement:create" | "procurement:approve" | "procurement:receive"
  | "suppliers:read" | "suppliers:write" | "analytics:run" | "anomaly:manage"
  | "reports:export" | "copilot:use" | "alerts:manage";

const ALL: Capability[] = [
  "inventory:read", "inventory:write", "inventory:adjust", "inventory:transfer", "inventory:wastage", "inventory:import",
  "products:write", "facilities:manage", "users:manage",
  "procurement:read", "procurement:create", "procurement:approve", "procurement:receive",
  "suppliers:read", "suppliers:write", "analytics:run", "anomaly:manage", "reports:export", "copilot:use", "alerts:manage",
];

export const ROLE_CAPS: Record<RoleName, Capability[]> = {
  SYSTEM_ADMIN: ALL,
  HOSPITAL_ADMIN: ALL.filter((c) => c !== "users:manage"),
  INVENTORY_MANAGER: [
    "inventory:read", "inventory:write", "inventory:adjust", "inventory:transfer", "inventory:wastage", "inventory:import",
    "products:write", "procurement:read", "procurement:create", "procurement:receive",
    "suppliers:read", "suppliers:write", "analytics:run", "anomaly:manage", "reports:export", "copilot:use", "alerts:manage",
  ],
  PHARMACIST: [
    "inventory:read", "inventory:write", "inventory:wastage", "procurement:read", "suppliers:read",
    "reports:export", "copilot:use", "alerts:manage",
  ],
  // Vendors only see their own purchase orders and their own supplier scorecard.
  VENDOR: ["procurement:read", "suppliers:read"],
};

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: RoleName;
  supplierId: string | null;
  facilityIds: string[];
  allFacilities: boolean;
}

export const can = (user: AuthUser, cap: Capability) => ROLE_CAPS[user.role].includes(cap);

export function assertCan(user: AuthUser, cap: Capability) {
  if (!can(user, cap)) throw forbidden(`Your role (${user.role.replace("_", " ").toLowerCase()}) cannot perform this action`);
}

/** Server-side facility check: never trust a facility id sent by the browser. */
export function assertFacility(user: AuthUser, facilityId: string) {
  if (!user.facilityIds.includes(facilityId)) throw forbidden("You do not have access to this facility");
}

/** Returns the requested facility (validated) or all facilities the user may see. */
export function scopeFacilities(user: AuthUser, requested?: string | null): string[] {
  if (requested) {
    assertFacility(user, requested);
    return [requested];
  }
  return user.facilityIds;
}
