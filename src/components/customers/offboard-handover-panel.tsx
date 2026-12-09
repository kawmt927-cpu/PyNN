"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { POOL_OWNER_VALUE } from "@/lib/customers/constants";
import {
  markResignedOnlyAction,
  runOffboardHandoverAction,
} from "@/app/(dashboard)/customers/offboard/actions";
import type { OffboardInventory } from "@/lib/sales/offboard";
import { CONTRACT_STATUS_LABELS, ROLE_LABELS } from "@/lib/permissions";

type SalesOption = { id: string; name: string };

type Props = {
  candidates: SalesOption[];
  salesUsers: SalesOption[];
  initialInventory: OffboardInventory | null;
  initialFromUserId: string;
  canMarkResigned: boolean;
};

export function OffboardHandoverPanel({
  candidates,
  salesUsers,
  initialInventory,
  initialFromUserId,
  canMarkResigned,
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [fromUserId, setFromUserId] = useState(initialFromUserId);
  const [inventory, setInventory] = useState<OffboardInventory | null>(initialInventory);
  const [mode, setMode] = useState<"release" | "transfer">("release");
  const [customerTargetUserId, setCustomerTargetUserId] = useState("");
  const [opportunityTargetUserId, setOpportunityTargetUserId] = useState(POOL_OWNER_VALUE);
  const [contractTargetUserId, setContractTargetUserId] = useState("");
  const [markResigned, setMarkResigned] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    setFromUserId(initialFromUserId);
    setInventory(initialInventory);
  }, [initialFromUserId, initialInventory]);

  const successorOptions = useMemo(
    () => salesUsers.filter((u) => u.id !== fromUserId),
    [salesUsers, fromUserId]
  );

  const hasActiveContracts = (inventory?.activeContracts.length ?? 0) > 0;

  function onSelectUser(nextId: string) {
    setFromUserId(nextId);
    setError(null);
    setSuccess(null);
    setMarkResigned(false);
    if (!nextId) {
      setInventory(null);
      return;
    }
    router.push(`/customers/offboard?userId=${encodeURIComponent(nextId)}`);
  }

  function onModeChange(next: "release" | "transfer") {
    setMode(next);
    if (next === "release") {
      setOpportunityTargetUserId(POOL_OWNER_VALUE);
      setContractTargetUserId("");
    } else if (customerTargetUserId) {
      setOpportunityTargetUserId(customerTargetUserId);
      setContractTargetUserId(customerTargetUserId);
    } else {
      setOpportunityTargetUserId("");
      setContractTargetUserId("");
    }
  }

  function onCustomerTargetChange(next: string) {
    setCustomerTargetUserId(next);
    if (mode === "transfer") {
      setOpportunityTargetUserId(next);
      setContractTargetUserId(next);
    }
  }

  function submitHandover() {
    setError(null);
    setSuccess(null);
    if (!fromUserId) {
      setError("请选择离职销售");
      return;
    }
    if (mode === "transfer" && !customerTargetUserId) {
      setError("转交时请选择客户接手人");
      return;
    }
    if (!opportunityTargetUserId) {
      setError("请选择未签约商机去向（接手人或公海）");
      return;
    }
    if (hasActiveContracts && !contractTargetUserId) {
      setError("有进行中合同，请选择合同接手人（合同不能进公海）");
      return;
    }

    const fd = new FormData();
    fd.set("fromUserId", fromUserId);
    fd.set("mode", mode);
    if (mode === "transfer") fd.set("customerTargetUserId", customerTargetUserId);
    fd.set("opportunityTargetUserId", opportunityTargetUserId);
    if (contractTargetUserId) fd.set("contractTargetUserId", contractTargetUserId);
    if (markResigned) fd.set("markResigned", "1");

    startTransition(async () => {
      const res = await runOffboardHandoverAction(fd);
      if (res.error) {
        setError(res.error);
        return;
      }
      const r = res.result!;
      const parts = [
        r.customersReleased ? `释放客户 ${r.customersReleased}` : null,
        r.customersTransferred ? `转交客户 ${r.customersTransferred}` : null,
        r.opportunitiesReleased ? `释放商机 ${r.opportunitiesReleased}` : null,
        r.opportunitiesTransferred ? `转交商机 ${r.opportunitiesTransferred}` : null,
        r.contractsTransferred ? `转交合同 ${r.contractsTransferred}` : null,
        r.assistantsRemoved ? `移除协助 ${r.assistantsRemoved}` : null,
        r.claimsRejected ? `作废认领 ${r.claimsRejected}` : null,
        r.weeklyReassigned ? `转交周任务 ${r.weeklyReassigned}` : null,
        r.weeklyCancelled ? `取消周任务 ${r.weeklyCancelled}` : null,
        r.ownershipLogs ? `归属变更记录 ${r.ownershipLogs}` : null,
        r.markedResigned ? "已标记离职" : null,
      ].filter(Boolean);
      setSuccess(parts.length ? parts.join("；") : "交接完成（无待处理资产）");
      router.refresh();
    });
  }

  function submitMarkResignedOnly() {
    if (!fromUserId) return;
    setError(null);
    setSuccess(null);
    const fd = new FormData();
    fd.set("userId", fromUserId);
    startTransition(async () => {
      const res = await markResignedOnlyAction(fd);
      if (res.error) {
        setError(res.error);
        return;
      }
      setSuccess("已标记为离职");
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">选择离职销售</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="fromUserId">销售账号</Label>
            <select
              id="fromUserId"
              className="h-10 w-full max-w-md rounded-md border border-input bg-background px-3 text-sm"
              value={fromUserId}
              onChange={(e) => onSelectUser(e.target.value)}
              disabled={pending}
            >
              <option value="">请选择</option>
              {candidates.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>
          {inventory ? (
            <div className="rounded-md border bg-muted/30 p-4 text-sm">
              <p className="font-medium">
                {inventory.user.name}
                <span className="ml-2 font-normal text-muted-foreground">
                  {ROLE_LABELS[inventory.user.role]} ·{" "}
                  {inventory.user.enabled ? "在职" : "已离职/停用"}
                </span>
              </p>
              <ul className="mt-3 grid gap-1 text-muted-foreground sm:grid-cols-2">
                <li>负责客户：{inventory.ownedCustomers.length}</li>
                <li>协助客户：{inventory.assistedCustomers.length}</li>
                <li>未签约商机：{inventory.openOpportunities.length}</li>
                <li>进行中合同：{inventory.activeContracts.length}</li>
                <li>待审认领：{inventory.pendingClaimCount}</li>
                <li>未完成周任务：{inventory.pendingWeeklyAssignmentCount}</li>
              </ul>
              {inventory.ownedCustomers.length > 0 ? (
                <details className="mt-3">
                  <summary className="cursor-pointer text-foreground">负责客户列表</summary>
                  <ul className="mt-2 max-h-40 list-inside list-disc overflow-y-auto">
                    {inventory.ownedCustomers.map((c) => (
                      <li key={c.id}>{c.name}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
              {inventory.openOpportunities.length > 0 ? (
                <details className="mt-2">
                  <summary className="cursor-pointer text-foreground">未签约商机列表</summary>
                  <ul className="mt-2 max-h-40 list-inside list-disc overflow-y-auto">
                    {inventory.openOpportunities.map((o) => (
                      <li key={o.id}>
                        {o.title}
                        {o.customerName ? `（${o.customerName}）` : ""}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              {inventory.activeContracts.length > 0 ? (
                <details className="mt-2">
                  <summary className="cursor-pointer text-foreground">进行中合同列表</summary>
                  <ul className="mt-2 max-h-40 list-inside list-disc overflow-y-auto">
                    {inventory.activeContracts.map((c) => (
                      <li key={c.id}>
                        {c.title}
                        <span className="text-muted-foreground">
                          （{CONTRACT_STATUS_LABELS[c.status]}）
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {inventory && inventory.user.enabled ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">交接方式</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="mode"
                  checked={mode === "release"}
                  onChange={() => onModeChange("release")}
                  disabled={pending}
                />
                一键释放公海（客户进公海）
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="mode"
                  checked={mode === "transfer"}
                  onChange={() => onModeChange("transfer")}
                  disabled={pending}
                />
                一键转交（客户交给接手人）
              </label>
            </div>

            {mode === "transfer" ? (
              <div className="space-y-2">
                <Label htmlFor="customerTarget">客户接手人</Label>
                <select
                  id="customerTarget"
                  className="h-10 w-full max-w-md rounded-md border border-input bg-background px-3 text-sm"
                  value={customerTargetUserId}
                  onChange={(e) => onCustomerTargetChange(e.target.value)}
                  disabled={pending}
                  required
                >
                  <option value="">请选择</option>
                  {successorOptions.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="opportunityTarget">未签约商机去向</Label>
              <select
                id="opportunityTarget"
                className="h-10 w-full max-w-md rounded-md border border-input bg-background px-3 text-sm"
                value={opportunityTargetUserId}
                onChange={(e) => setOpportunityTargetUserId(e.target.value)}
                disabled={pending}
              >
                <option value={POOL_OWNER_VALUE}>公海池（未分配）</option>
                {successorOptions.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                已签约/已放弃商机保留历史负责人。归属变更会写入操作记录。
              </p>
            </div>

            {hasActiveContracts ? (
              <div className="space-y-2">
                <Label htmlFor="contractTarget">进行中合同接手人 *</Label>
                <select
                  id="contractTarget"
                  className="h-10 w-full max-w-md rounded-md border border-input bg-background px-3 text-sm"
                  value={contractTargetUserId}
                  onChange={(e) => setContractTargetUserId(e.target.value)}
                  disabled={pending}
                  required
                >
                  <option value="">请选择</option>
                  {successorOptions.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-muted-foreground">
                  合同不能进公海；已终止合同保留历史负责人，不参与交接。
                </p>
              </div>
            ) : null}

            {canMarkResigned ? (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={markResigned}
                  onChange={(e) => setMarkResigned(e.target.checked)}
                  disabled={pending}
                />
                交接完成后将账号标记为离职（停用登录，保留企微绑定）
              </label>
            ) : (
              <p className="text-xs text-muted-foreground">
                销管可完成释放/转交；标记离职需管理员操作。
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={submitHandover} disabled={pending || !fromUserId}>
                {pending ? "处理中…" : "确认执行交接"}
              </Button>
              {canMarkResigned && inventory.blockingCount === 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={submitMarkResignedOnly}
                  disabled={pending}
                >
                  仅标记离职
                </Button>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {inventory && !inventory.user.enabled ? (
        <p className="text-sm text-muted-foreground">该账号已是离职/停用状态。</p>
      ) : null}

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {success ? <p className="text-sm text-green-700">{success}</p> : null}
    </div>
  );
}
