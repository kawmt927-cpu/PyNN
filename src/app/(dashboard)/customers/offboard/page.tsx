import Link from "next/link";
import { requireRole } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { listSalesUsersForSelect } from "@/lib/sales/selectable-users";
import { getOffboardInventory } from "@/lib/sales/offboard";
import { SALES_FUNCTION_ROLES } from "@/lib/sales/team-performance";
import { Button } from "@/components/ui/button";
import { OffboardHandoverPanel } from "@/components/customers/offboard-handover-panel";

type Props = {
  searchParams: Promise<{ userId?: string }>;
};

export default async function CustomersOffboardPage({ searchParams }: Props) {
  const session = await requireRole(["SALES_MANAGER", "ADMIN"]);
  const { userId: rawUserId } = await searchParams;
  const fromUserId = rawUserId?.trim() ?? "";

  const [candidates, salesUsers, inventory] = await Promise.all([
    prisma.user.findMany({
      where: {
        role: { in: SALES_FUNCTION_ROLES },
        id: { not: session.user.id },
        OR: [
          { personnelProfile: { enabled: true } },
          { personnelProfile: null },
          // 已停用但仍可能有残留资产，允许选中继续清理
          { ownedCustomers: { some: {} } },
          { ownedOpportunities: { some: { status: "NOT_SIGNED" } } },
          {
            contracts: {
              some: {
                status: {
                  in: [
                    "PENDING_APPROVAL",
                    "REJECTED",
                    "PENDING_SIGN",
                    "SIGNED_PENDING_IMPL",
                    "IMPLEMENTING",
                    "ACCEPTED",
                    "MAINTAINING",
                  ],
                },
              },
            },
          },
          { assistedCustomers: { some: {} } },
        ],
      },
      select: { id: true, name: true, role: true },
      orderBy: { name: "asc" },
    }),
    listSalesUsersForSelect({
      viewer: { id: session.user.id, role: session.user.role },
      roles: ["SALES", "SALES_MANAGER", "ADMIN"],
    }),
    fromUserId ? getOffboardInventory(fromUserId) : Promise.resolve(null),
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">销售离职交接</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            一键释放公海或转交客户/未签约商机/进行中合同；归属变更写入操作记录。离职状态以
            CRM 为准，不同步改企微。
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href="/customers">返回客户</Link>
        </Button>
      </div>

      <OffboardHandoverPanel
        candidates={candidates.map((u) => ({ id: u.id, name: u.name }))}
        salesUsers={salesUsers}
        initialInventory={inventory}
        initialFromUserId={inventory ? fromUserId : ""}
        canMarkResigned={session.user.role === "ADMIN"}
      />
    </div>
  );
}
