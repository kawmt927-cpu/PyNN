import type { ContractStatus, UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { POOL_OWNER_VALUE } from "@/lib/customers/constants";
import { assertSelectableSalesOwner } from "@/lib/sales/selectable-users";
import { CUSTOMER_ASSIGNABLE_ROLES } from "@/lib/customers/access";
import { ENTITY_TYPES, recordOwnershipChangesBulk } from "@/lib/audit/ownership-change";
import { staffCategoryForRole } from "@/lib/wecom/access-request";

/** 离职交接需转交的合同：未终止（含待审/驳回/维保等） */
export const OFFBOARD_ACTIVE_CONTRACT_STATUSES: ContractStatus[] = [
  "PENDING_APPROVAL",
  "REJECTED",
  "PENDING_SIGN",
  "SIGNED_PENDING_IMPL",
  "IMPLEMENTING",
  "ACCEPTED",
  "MAINTAINING",
];

export type OffboardInventory = {
  user: {
    id: string;
    name: string;
    role: UserRole;
    enabled: boolean;
    wecomUserId: string | null;
  };
  ownedCustomers: Array<{ id: string; name: string }>;
  assistedCustomers: Array<{ id: string; name: string }>;
  openOpportunities: Array<{ id: string; title: string; customerName: string | null }>;
  activeContracts: Array<{ id: string; title: string; status: ContractStatus }>;
  pendingClaimCount: number;
  pendingWeeklyAssignmentCount: number;
  blockingCount: number;
};

export type OffboardMode = "release" | "transfer";

export type OffboardHandoverInput = {
  actorUserId: string;
  actorRole: UserRole;
  fromUserId: string;
  mode: OffboardMode;
  /** 转交时必填；释放时忽略（一律进公海） */
  customerTargetUserId?: string | null;
  /**
   * 未签约商机去向：用户 id，或 POOL_OWNER_VALUE / null 表示公海。
   * 未传时：释放→公海；转交→与客户同一接手人。
   */
  opportunityTargetUserId?: string | null;
  /**
   * 进行中合同接手人（合同不可进公海）。
   * 未传时：转交→客户接手人；释放→必须显式指定。
   */
  contractTargetUserId?: string | null;
  /** 仅 ADMIN；交接后标记人事档案停用 */
  markResigned?: boolean;
};

export type OffboardHandoverResult = {
  customersReleased: number;
  customersTransferred: number;
  assistantsRemoved: number;
  opportunitiesReleased: number;
  opportunitiesTransferred: number;
  contractsTransferred: number;
  claimsRejected: number;
  weeklyCancelled: number;
  weeklyReassigned: number;
  ownershipLogs: number;
  markedResigned: boolean;
};

function canRunOffboard(role: UserRole) {
  return role === "SALES_MANAGER" || role === "ADMIN";
}

export async function getOffboardInventory(fromUserId: string): Promise<OffboardInventory | null> {
  const user = await prisma.user.findUnique({
    where: { id: fromUserId },
    select: {
      id: true,
      name: true,
      role: true,
      wecomUserId: true,
      personnelProfile: { select: { enabled: true } },
    },
  });
  if (!user) return null;

  const [
    ownedCustomers,
    assistedRows,
    openOpportunities,
    activeContracts,
    pendingClaimCount,
    pendingWeeklyAssignmentCount,
  ] = await Promise.all([
    prisma.customer.findMany({
      where: { ownerId: fromUserId },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.customerAssistant.findMany({
      where: { userId: fromUserId },
      select: { customer: { select: { id: true, name: true } } },
      orderBy: { customer: { name: "asc" } },
    }),
    prisma.opportunity.findMany({
      where: { ownerId: fromUserId, status: "NOT_SIGNED" },
      select: {
        id: true,
        title: true,
        customer: { select: { name: true } },
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.contract.findMany({
      where: {
        ownerId: fromUserId,
        status: { in: OFFBOARD_ACTIVE_CONTRACT_STATUSES },
      },
      select: { id: true, title: true, status: true },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.customerClaimRequest.count({
      where: { requesterId: fromUserId, status: "PENDING" },
    }),
    prisma.salesWeeklyAssignment.count({
      where: {
        assigneeId: fromUserId,
        status: { in: ["PENDING", "PENDING_CONFIRM"] },
      },
    }),
  ]);

  const assistedCustomers = assistedRows.map((r) => r.customer);
  const blockingCount =
    ownedCustomers.length + openOpportunities.length + activeContracts.length;

  return {
    user: {
      id: user.id,
      name: user.name,
      role: user.role,
      enabled: user.personnelProfile?.enabled !== false,
      wecomUserId: user.wecomUserId,
    },
    ownedCustomers,
    assistedCustomers,
    openOpportunities: openOpportunities.map((o) => ({
      id: o.id,
      title: o.title,
      customerName: o.customer?.name ?? null,
    })),
    activeContracts,
    pendingClaimCount,
    pendingWeeklyAssignmentCount,
    blockingCount,
  };
}

async function resolveTargetOwnerId(
  actorRole: UserRole,
  actorUserId: string,
  raw: string | null | undefined,
  opts: { allowPool: boolean; requiredLabel: string }
): Promise<string | null> {
  if (raw === undefined || raw === null || raw === "" || raw === POOL_OWNER_VALUE) {
    if (!opts.allowPool) throw new Error(`${opts.requiredLabel}不能为空`);
    return null;
  }
  await assertSelectableSalesOwner(actorRole, actorUserId, raw, CUSTOMER_ASSIGNABLE_ROLES);
  return raw;
}

async function resolveUserName(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true },
  });
  return user?.name ?? null;
}

export async function executeOffboardHandover(
  input: OffboardHandoverInput
): Promise<OffboardHandoverResult> {
  if (!canRunOffboard(input.actorRole)) {
    throw new Error("仅销售管理或管理员可执行离职交接");
  }
  if (input.fromUserId === input.actorUserId) {
    throw new Error("不能对自己执行离职交接");
  }
  if (input.markResigned && input.actorRole !== "ADMIN") {
    throw new Error("仅管理员可将账号标记为离职");
  }

  const fromUser = await prisma.user.findUnique({
    where: { id: input.fromUserId },
    select: {
      id: true,
      name: true,
      role: true,
      personnelProfile: { select: { enabled: true, id: true } },
    },
  });
  if (!fromUser) throw new Error("目标用户不存在");

  let customerTargetId: string | null;
  if (input.mode === "release") {
    customerTargetId = null;
  } else {
    customerTargetId = await resolveTargetOwnerId(
      input.actorRole,
      input.actorUserId,
      input.customerTargetUserId,
      { allowPool: false, requiredLabel: "客户接手人" }
    );
    if (customerTargetId === input.fromUserId) {
      throw new Error("客户接手人不能是离职本人");
    }
  }

  const oppRaw =
    input.opportunityTargetUserId !== undefined
      ? input.opportunityTargetUserId
      : input.mode === "release"
        ? POOL_OWNER_VALUE
        : customerTargetId;

  const opportunityTargetId = await resolveTargetOwnerId(
    input.actorRole,
    input.actorUserId,
    oppRaw,
    { allowPool: true, requiredLabel: "商机接手人" }
  );
  if (opportunityTargetId === input.fromUserId) {
    throw new Error("商机接手人不能是离职本人");
  }

  const ownedCustomers = await prisma.customer.findMany({
    where: { ownerId: input.fromUserId },
    select: { id: true, name: true },
  });
  const openOpps = await prisma.opportunity.findMany({
    where: { ownerId: input.fromUserId, status: "NOT_SIGNED" },
    select: { id: true, title: true },
  });
  const activeContracts = await prisma.contract.findMany({
    where: {
      ownerId: input.fromUserId,
      status: { in: OFFBOARD_ACTIVE_CONTRACT_STATUSES },
    },
    select: { id: true, title: true },
  });

  let contractTargetId: string | null = null;
  if (activeContracts.length > 0) {
    const contractRaw =
      input.contractTargetUserId !== undefined && input.contractTargetUserId !== ""
        ? input.contractTargetUserId
        : input.mode === "transfer"
          ? customerTargetId
          : null;
    contractTargetId = await resolveTargetOwnerId(
      input.actorRole,
      input.actorUserId,
      contractRaw,
      { allowPool: false, requiredLabel: "合同接手人" }
    );
    if (contractTargetId === input.fromUserId) {
      throw new Error("合同接手人不能是离职本人");
    }
  }

  const [customerTargetName, opportunityTargetName, contractTargetName] = await Promise.all([
    resolveUserName(customerTargetId),
    resolveUserName(opportunityTargetId),
    resolveUserName(contractTargetId),
  ]);

  const result: OffboardHandoverResult = {
    customersReleased: 0,
    customersTransferred: 0,
    assistantsRemoved: 0,
    opportunitiesReleased: 0,
    opportunitiesTransferred: 0,
    contractsTransferred: 0,
    claimsRejected: 0,
    weeklyCancelled: 0,
    weeklyReassigned: 0,
    ownershipLogs: 0,
    markedResigned: false,
  };

  const ownedCustomerIds = ownedCustomers.map((c) => c.id);
  const openOppIds = openOpps.map((o) => o.id);
  const activeContractIds = activeContracts.map((c) => c.id);
  const reason = `离职交接（${fromUser.name}）`;

  await prisma.$transaction(async (tx) => {
    if (ownedCustomerIds.length > 0) {
      await tx.customer.updateMany({
        where: { id: { in: ownedCustomerIds } },
        data: { ownerId: customerTargetId },
      });
      if (customerTargetId) {
        result.customersTransferred = ownedCustomerIds.length;
      } else {
        result.customersReleased = ownedCustomerIds.length;
      }

      const claimUpdate = await tx.customerClaimRequest.updateMany({
        where: { customerId: { in: ownedCustomerIds }, status: "PENDING" },
        data: {
          status: "REJECTED",
          reviewerId: input.actorUserId,
          reviewNote:
            input.mode === "release"
              ? "离职交接：客户已释放到公海池"
              : "离职交接：客户已转交，认领作废",
          reviewedAt: new Date(),
        },
      });
      result.claimsRejected += claimUpdate.count;
    }

    const assistDelete = await tx.customerAssistant.deleteMany({
      where: { userId: input.fromUserId },
    });
    result.assistantsRemoved = assistDelete.count;

    const requesterClaims = await tx.customerClaimRequest.updateMany({
      where: { requesterId: input.fromUserId, status: "PENDING" },
      data: {
        status: "REJECTED",
        reviewerId: input.actorUserId,
        reviewNote: "离职交接：申请人已交接/离职，认领作废",
        reviewedAt: new Date(),
      },
    });
    result.claimsRejected += requesterClaims.count;

    if (openOppIds.length > 0) {
      await tx.opportunity.updateMany({
        where: { id: { in: openOppIds } },
        data: { ownerId: opportunityTargetId },
      });
      if (opportunityTargetId) {
        result.opportunitiesTransferred = openOppIds.length;
      } else {
        result.opportunitiesReleased = openOppIds.length;
      }
    }

    if (activeContractIds.length > 0 && contractTargetId) {
      await tx.contract.updateMany({
        where: { id: { in: activeContractIds } },
        data: { ownerId: contractTargetId },
      });
      result.contractsTransferred = activeContractIds.length;
    }

    const pendingAssignments = await tx.salesWeeklyAssignment.findMany({
      where: {
        assigneeId: input.fromUserId,
        status: { in: ["PENDING", "PENDING_CONFIRM"] },
      },
      select: { id: true, customerId: true, opportunityId: true },
    });

    for (const row of pendingAssignments) {
      const canReassignOpp =
        Boolean(opportunityTargetId) &&
        row.opportunityId != null &&
        openOppIds.includes(row.opportunityId);
      const canReassignCustomer =
        Boolean(customerTargetId) &&
        row.customerId != null &&
        ownedCustomerIds.includes(row.customerId);

      const nextAssignee = canReassignOpp
        ? opportunityTargetId
        : canReassignCustomer
          ? customerTargetId
          : null;

      if (nextAssignee) {
        await tx.salesWeeklyAssignment.update({
          where: { id: row.id },
          data: { assigneeId: nextAssignee },
        });
        result.weeklyReassigned += 1;
      } else {
        await tx.salesWeeklyAssignment.update({
          where: { id: row.id },
          data: { status: "CANCELLED" },
        });
        result.weeklyCancelled += 1;
      }
    }

    const logRows = [
      ...ownedCustomers.map((c) => ({
        entityType: ENTITY_TYPES.CUSTOMER,
        entityId: c.id,
        entityTitle: c.name,
        fromOwnerName: fromUser.name,
        toOwnerName: customerTargetName,
      })),
      ...openOpps.map((o) => ({
        entityType: ENTITY_TYPES.OPPORTUNITY,
        entityId: o.id,
        entityTitle: o.title,
        fromOwnerName: fromUser.name,
        toOwnerName: opportunityTargetName,
      })),
      ...activeContracts.map((c) => ({
        entityType: ENTITY_TYPES.CONTRACT,
        entityId: c.id,
        entityTitle: c.title,
        fromOwnerName: fromUser.name,
        toOwnerName: contractTargetName,
      })),
    ];

    await recordOwnershipChangesBulk(tx, {
      actorUserId: input.actorUserId,
      reason,
      rows: logRows,
    });
    result.ownershipLogs = logRows.length;

    if (input.markResigned) {
      const stillOwns = await tx.customer.count({ where: { ownerId: input.fromUserId } });
      const stillOpps = await tx.opportunity.count({
        where: { ownerId: input.fromUserId, status: "NOT_SIGNED" },
      });
      const stillContracts = await tx.contract.count({
        where: {
          ownerId: input.fromUserId,
          status: { in: OFFBOARD_ACTIVE_CONTRACT_STATUSES },
        },
      });
      if (stillOwns > 0 || stillOpps > 0 || stillContracts > 0) {
        throw new Error("仍有负责客户、未签约商机或进行中合同，无法标记离职");
      }

      if (fromUser.personnelProfile) {
        await tx.personnelProfile.update({
          where: { userId: input.fromUserId },
          data: { enabled: false },
        });
      } else {
        await tx.personnelProfile.create({
          data: {
            userId: input.fromUserId,
            staffCategory: staffCategoryForRole(fromUser.role),
            enabled: false,
          },
        });
      }
      await tx.user.update({
        where: { id: input.fromUserId },
        data: {
          includeInTeamPerformance: false,
          includeInMonthlyAssessment: false,
        },
      });
      result.markedResigned = true;
    }
  });

  return result;
}

/** 仅标记离职（资产已清空时） */
export async function markUserResigned(input: {
  actorUserId: string;
  actorRole: UserRole;
  userId: string;
}) {
  if (input.actorRole !== "ADMIN") {
    throw new Error("仅管理员可将账号标记为离职");
  }
  if (input.userId === input.actorUserId) {
    throw new Error("不能停用自己的账号");
  }

  const inventory = await getOffboardInventory(input.userId);
  if (!inventory) throw new Error("用户不存在");
  if (inventory.blockingCount > 0) {
    throw new Error(
      `仍有 ${inventory.ownedCustomers.length} 个负责客户、${inventory.openOpportunities.length} 个未签约商机、${inventory.activeContracts.length} 份进行中合同，请先交接`
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.customerAssistant.deleteMany({ where: { userId: input.userId } });
    await tx.customerClaimRequest.updateMany({
      where: { requesterId: input.userId, status: "PENDING" },
      data: {
        status: "REJECTED",
        reviewerId: input.actorUserId,
        reviewNote: "账号已标记离职，认领作废",
        reviewedAt: new Date(),
      },
    });
    await tx.salesWeeklyAssignment.updateMany({
      where: {
        assigneeId: input.userId,
        status: { in: ["PENDING", "PENDING_CONFIRM"] },
      },
      data: { status: "CANCELLED" },
    });

    const user = await tx.user.findUnique({
      where: { id: input.userId },
      select: { role: true },
    });
    if (!user) throw new Error("用户不存在");
    const profile = await tx.personnelProfile.findUnique({ where: { userId: input.userId } });
    if (profile) {
      await tx.personnelProfile.update({
        where: { userId: input.userId },
        data: { enabled: false },
      });
    } else {
      await tx.personnelProfile.create({
        data: {
          userId: input.userId,
          staffCategory: staffCategoryForRole(user.role),
          enabled: false,
        },
      });
    }
    await tx.user.update({
      where: { id: input.userId },
      data: {
        includeInTeamPerformance: false,
        includeInMonthlyAssessment: false,
      },
    });
  });
}
