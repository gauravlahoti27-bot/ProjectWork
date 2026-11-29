import type { Db } from "../db";

type Client = Pick<Db, "auditLog">;

export interface AuditEntry {
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  facilityId?: string | null;
  details?: Record<string, unknown>;
}

export async function audit(client: Client, e: AuditEntry) {
  await client.auditLog.create({
    data: {
      // The scheduler acts as the internal "system" actor, which has no User row.
      userId: e.userId && e.userId !== "system" ? e.userId : null,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId ?? null,
      facilityId: e.facilityId ?? null,
      details: ({ ...(e.userId === "system" ? { actor: "system" } : {}), ...(e.details ?? {}) }) as object,
    },
  });
}
