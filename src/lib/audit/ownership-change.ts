import type { Prisma } from "@prisma/client";
import { ENTITY_TYPES, type EntityType, recordEntityOperation } from "@/lib/audit/entity-operation-log";

export { ENTITY_TYPES };
export type { EntityType };

const POOL_LABEL = "公海池";

export function ownershipLabel(name: string | null | undefined) {
  return name?.trim() || POOL_LABEL;
}

/** 单条归属变更操作日志（展示在实体详情） */
export async function recordOwnershipChange(input: {
  entityType: EntityType;
  entityId: string;
  actorUserId: string;
  entityTitle: string;
  fromOwnerName: string | null | undefined;
  toOwnerName: string | null | undefined;
  reason: string;
  extraDetail?: string | null;
}) {
  const fromLabel = ownershipLabel(input.fromOwnerName);
  const toLabel = ownershipLabel(input.toOwnerName);
  if (fromLabel === toLabel) return;

  await recordEntityOperation({
    entityType: input.entityType,
    entityId: input.entityId,
    userId: input.actorUserId,
    action: "归属变更",
    summary: `负责人：${fromLabel} → ${toLabel}`,
    detail: [
      `对象：${input.entityTitle}`,
      `原因：${input.reason}`,
      input.extraDetail?.trim() || null,
    ]
      .filter(Boolean)
      .join("\n"),
  });
}

type OwnershipLogRow = {
  entityType: EntityType;
  entityId: string;
  entityTitle: string;
  fromOwnerName: string | null;
  toOwnerName: string | null;
};

/** 批量写入归属变更日志（离职交接等） */
export async function recordOwnershipChangesBulk(
  tx: Prisma.TransactionClient | typeof import("@/lib/prisma").prisma,
  input: {
    actorUserId: string;
    reason: string;
    rows: OwnershipLogRow[];
  }
) {
  const data = input.rows
    .map((row) => {
      const fromLabel = ownershipLabel(row.fromOwnerName);
      const toLabel = ownershipLabel(row.toOwnerName);
      if (fromLabel === toLabel) return null;
      return {
        entityType: row.entityType,
        entityId: row.entityId,
        userId: input.actorUserId,
        action: "归属变更",
        summary: `负责人：${fromLabel} → ${toLabel}`,
        detail: `对象：${row.entityTitle}\n原因：${input.reason}`,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row != null);

  if (data.length === 0) return;
  await tx.entityOperationLog.createMany({ data });
}
