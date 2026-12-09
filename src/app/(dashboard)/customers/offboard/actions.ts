"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import type { ActionResult } from "@/lib/action-result";
import { POOL_OWNER_VALUE } from "@/lib/customers/constants";
import {
  executeOffboardHandover,
  getOffboardInventory,
  markUserResigned,
  type OffboardMode,
} from "@/lib/sales/offboard";

function formatError(error: unknown): ActionResult {
  if (error instanceof Error) return { error: error.message };
  return { error: "操作失败" };
}

export async function runOffboardHandoverAction(formData: FormData): Promise<
  ActionResult & {
    result?: Awaited<ReturnType<typeof executeOffboardHandover>>;
  }
> {
  try {
    const session = await requireRole(["SALES_MANAGER", "ADMIN"]);
    const fromUserId = String(formData.get("fromUserId") ?? "").trim();
    const mode = String(formData.get("mode") ?? "").trim() as OffboardMode;
    if (!fromUserId) return { error: "请选择离职销售" };
    if (mode !== "release" && mode !== "transfer") {
      return { error: "请选择交接方式" };
    }

    const customerTargetRaw = String(formData.get("customerTargetUserId") ?? "").trim();
    const opportunityTargetRaw = String(formData.get("opportunityTargetUserId") ?? "").trim();
    const contractTargetRaw = String(formData.get("contractTargetUserId") ?? "").trim();
    const markResigned = formData.get("markResigned") === "1";

    const result = await executeOffboardHandover({
      actorUserId: session.user.id,
      actorRole: session.user.role,
      fromUserId,
      mode,
      customerTargetUserId:
        mode === "transfer" ? customerTargetRaw || undefined : POOL_OWNER_VALUE,
      opportunityTargetUserId: opportunityTargetRaw || undefined,
      contractTargetUserId: contractTargetRaw || undefined,
      markResigned,
    });

    revalidatePath("/customers");
    revalidatePath("/opportunities");
    revalidatePath("/contracts");
    revalidatePath("/customers/offboard");
    revalidatePath("/admin/users");
    revalidatePath("/today-work");
    revalidatePath("/approvals");

    return { result };
  } catch (error) {
    return formatError(error);
  }
}

export async function markResignedOnlyAction(formData: FormData): Promise<ActionResult> {
  try {
    const session = await requireRole(["ADMIN"]);
    const userId = String(formData.get("userId") ?? "").trim();
    if (!userId) return { error: "缺少用户" };

    await markUserResigned({
      actorUserId: session.user.id,
      actorRole: session.user.role,
      userId,
    });

    revalidatePath("/customers/offboard");
    revalidatePath("/admin/users");
    return {};
  } catch (error) {
    return formatError(error);
  }
}

export async function loadOffboardInventoryAction(fromUserId: string) {
  const session = await requireRole(["SALES_MANAGER", "ADMIN"]);
  void session;
  const id = fromUserId.trim();
  if (!id) return { error: "请选择用户" as const };
  const inventory = await getOffboardInventory(id);
  if (!inventory) return { error: "用户不存在" as const };
  return { inventory };
}
