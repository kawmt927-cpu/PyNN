import { Button } from "@/components/ui/button";
import { labelForConfig } from "@/lib/config-options";
import { OPPORTUNITY_STATUS_LABELS } from "@/lib/permissions";
import { formatAmount } from "@/lib/opportunities/funnel";
import { formatExpectedCloseMonth } from "@/lib/opportunities/expected-close-date";
import { withReturnTo } from "@/lib/navigation/return-to";
import type { CustomerLinkedOpportunity } from "@/lib/customers/linked-deals";
import { WorkspaceEntityLink } from "@/components/workspace/workspace-link";

type Props = {
  opportunities: CustomerLinkedOpportunity[];
  stageLabels: Record<string, string>;
  linkReturnTo?: string;
  /** 当前页客户为渠道时：首列展示主要客户名，悬停显示商机名 */
  preferCustomerName?: boolean;
};

export function CustomerOpportunitiesList({
  opportunities,
  stageLabels,
  linkReturnTo,
  preferCustomerName = false,
}: Props) {
  const href = (id: string) =>
    linkReturnTo ? withReturnTo(`/opportunities/${id}`, linkReturnTo) : `/opportunities/${id}`;

  if (opportunities.length === 0) {
    return <p className="text-sm text-muted-foreground">暂无商机</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className="pb-2 pr-4">
              {preferCustomerName ? "客户名称" : "商机名称"}
            </th>
            <th className="pb-2 pr-4">关联角色</th>
            <th className="pb-2 pr-4">阶段</th>
            <th className="pb-2 pr-4">状态</th>
            <th className="pb-2 pr-4">预计金额</th>
            <th className="pb-2 pr-4">预计签约</th>
            <th className="pb-2 pr-4">负责人</th>
            <th className="pb-2">操作</th>
          </tr>
        </thead>
        <tbody>
          {opportunities.map((row) => {
            const primaryLabel = preferCustomerName
              ? row.primaryCustomerName?.trim() || row.title
              : row.title;
            const hoverTitle = preferCustomerName ? row.title : undefined;

            return (
              <tr key={row.id} className="border-b last:border-0">
                <td className="py-3 pr-4 font-medium">
                  <WorkspaceEntityLink
                    kind="opportunity"
                    id={row.id}
                    href={href(row.id)}
                    title={row.title}
                    className="text-primary hover:underline"
                  >
                    <span title={hoverTitle}>{primaryLabel}</span>
                  </WorkspaceEntityLink>
                </td>
                <td className="py-3 pr-4 text-muted-foreground">
                  {row.relationRoles.length > 0 ? row.relationRoles.join(" / ") : "—"}
                </td>
                <td className="py-3 pr-4">{labelForConfig(stageLabels, row.stage)}</td>
                <td className="py-3 pr-4">{OPPORTUNITY_STATUS_LABELS[row.status]}</td>
                <td className="py-3 pr-4">{formatAmount(row.expectedAmount)}</td>
                <td className="py-3 pr-4">{formatExpectedCloseMonth(row.expectedCloseDate)}</td>
                <td className="py-3 pr-4">{row.owner?.name ?? "公海池"}</td>
                <td className="py-3">
                  <Button asChild variant="ghost" size="sm">
                    <WorkspaceEntityLink
                      kind="opportunity"
                      id={row.id}
                      href={href(row.id)}
                      title={row.title}
                    >
                      查看
                    </WorkspaceEntityLink>
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
