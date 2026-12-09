"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SelectField } from "@/components/ui/select-field";
import { OpportunityGradeSelect } from "@/components/opportunities/opportunity-grade-select";
import { CustomerSearchSelect } from "@/components/customers/customer-search-select";
import {
  CustomerFieldsSection,
  emptyCustomerDraft,
  type CustomerDraftValues,
} from "@/components/opportunities/customer-fields-section";
import {
  DealPartiesEditor,
  partiesToJson,
} from "@/components/deals/deal-parties-editor";
import type { DealPartyDraft } from "@/lib/deals/party-roles";
import { createOpportunity, updateOpportunity } from "@/app/(dashboard)/opportunities/actions";
import { toExpectedCloseMonthInput } from "@/lib/opportunities/expected-close-date";
import { OPPORTUNITY_GRADE } from "@/lib/opportunities/grade";
import { POOL_OWNER_VALUE } from "@/lib/customers/constants";
import type { ConfigOptionItem } from "@/lib/config-options";
import type { ActionResult } from "@/lib/action-result";
import type { OpportunityStatus } from "@prisma/client";
import { cn } from "@/lib/utils";
import { nextClientKey } from "@/lib/ui/stable-client-key";
import { ConfirmDestructiveDialog } from "@/components/ui/confirm-destructive-dialog";
import Link from "next/link";

type SalesOption = { id: string; name: string };

export type OpportunityFormValues = {
  title: string;
  customerId: string;
  expectedAmount: number;
  expectedCloseDate: string;
  stage: string;
  grade: string;
  requirementDesc: string | null;
  winProbability: number | null;
  competitor: string | null;
  notes: string | null;
  ownerId: string | null;
  status?: OpportunityStatus;
  amountLocked?: boolean;
};

type Props = {
  mode: "create" | "edit";
  opportunityId?: string;
  submitLabel: string;
  /** 用于编辑时展示已选客户名称 */
  initialCustomerName?: string;
  stageOptions: ConfigOptionItem[];
  opportunityGradeOptions: ConfigOptionItem[];
  sourceOptions: ConfigOptionItem[];
  typeOptions: ConfigOptionItem[];
  gradeOptions: ConfigOptionItem[];
  channelGradeOptions?: ConfigOptionItem[];
  currentUser: { id: string; name: string };
  /** 普通销售只读展示；不传则使用 currentUser */
  readOnlyOwner?: { id: string; name: string };
  showOwnerSelect?: boolean;
  salesUsers?: SalesOption[];
  initial?: Partial<OpportunityFormValues>;
  initialParties?: DealPartyDraft[];
};

function withEmptyOption(options: ConfigOptionItem[] | undefined, label = "请选择") {
  return [{ value: "", label }, ...(options ?? [])];
}

const FORM_GRID_CELL = "grid min-w-0 grid-rows-[2.75rem_auto] gap-2 space-y-0";
const FORM_GRID_LABEL = "self-end leading-snug";

function buildInitialState(
  currentUserId: string,
  initial?: Partial<OpportunityFormValues>
) {
  return {
    title: initial?.title ?? "",
    customerId: initial?.customerId ?? "",
    expectedAmount:
      initial?.expectedAmount != null ? String(initial.expectedAmount) : "",
    expectedCloseDate: initial?.expectedCloseDate
      ? toExpectedCloseMonthInput(initial.expectedCloseDate)
      : "",
    stage: initial?.stage ?? "",
    grade: initial?.grade || OPPORTUNITY_GRADE.P3,
    requirementDesc: initial?.requirementDesc ?? "",
    winProbability:
      initial?.winProbability != null ? String(initial.winProbability) : "",
    competitor: initial?.competitor ?? "",
    notes: initial?.notes ?? "",
    ownerId:
      initial && "ownerId" in initial
        ? (initial.ownerId ?? POOL_OWNER_VALUE)
        : currentUserId,
  };
}

function appendCustomerDraft(formData: FormData, customer: CustomerDraftValues) {
  formData.set("name", customer.name);
  formData.set("category", customer.category);
  formData.set("customerType", customer.customerType);
  formData.set("customerGrade", customer.customerGrade);
  formData.set("source", customer.source);
  formData.set("hospitalLevel", customer.hospitalLevel);
  formData.set("bedCount", customer.bedCount);
  formData.set("province", customer.province);
  formData.set("city", customer.city);
  formData.set("district", customer.district);
  formData.set("existingSystem", customer.existingSystem);
  formData.set("ownerId", customer.ownerId);
  formData.set("notes", customer.notes);
}

export function OpportunityForm({
  mode,
  opportunityId,
  submitLabel,
  initialCustomerName,
  stageOptions = [],
  opportunityGradeOptions = [],
  sourceOptions = [],
  typeOptions = [],
  gradeOptions = [],
  channelGradeOptions = [],
  currentUser,
  readOnlyOwner,
  showOwnerSelect,
  salesUsers = [],
  initial,
  initialParties = [],
}: Props) {
  const router = useRouter();
  const [customerMode, setCustomerMode] = useState<"existing" | "new">("existing");
  const [form, setForm] = useState(() => buildInitialState(currentUser.id, initial));
  const [customerLabel, setCustomerLabel] = useState(initialCustomerName ?? "");
  const [customerDraft, setCustomerDraft] = useState<CustomerDraftValues>(emptyCustomerDraft());
  const [parties, setParties] = useState<DealPartyDraft[]>(() =>
    initialParties.map((p) => ({ ...p, key: p.key || nextClientKey("party") }))
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [duplicateConfirm, setDuplicateConfirm] = useState<{
    message: string;
    existingHref: string;
  } | null>(null);

  const amountLocked = initial?.amountLocked ?? false;
  const fixedOwner = readOnlyOwner ?? currentUser;

  function patchForm(patch: Partial<typeof form>) {
    setForm((prev) => ({ ...prev, ...patch }));
  }

  function buildFormData(confirmDuplicate: boolean) {
    const formData = new FormData();
    formData.set("customerMode", mode === "edit" ? "existing" : customerMode);
    formData.set("title", form.title);
    formData.set("expectedAmount", form.expectedAmount);
    formData.set("expectedCloseDate", form.expectedCloseDate);
    formData.set("stage", form.stage);
    formData.set("grade", form.grade);
    formData.set("requirementDesc", form.requirementDesc);
    formData.set("winProbability", form.winProbability);
    formData.set("competitor", form.competitor);
    formData.set("notes", form.notes);
    formData.set(
      "ownerId",
      showOwnerSelect ? (form.ownerId ?? POOL_OWNER_VALUE) : fixedOwner.id
    );
    formData.set("partiesJson", partiesToJson(parties));
    if (confirmDuplicate) formData.set("confirmDuplicate", "1");

    if (mode === "create" && customerMode === "existing") {
      formData.set("customerId", form.customerId);
    } else if (mode === "create" && customerMode === "new") {
      appendCustomerDraft(formData, customerDraft);
    } else if (mode === "edit") {
      formData.set("customerId", form.customerId);
    }
    return formData;
  }

  function submitCreate(confirmDuplicate: boolean) {
    startTransition(async () => {
      setError(null);
      try {
        const result: ActionResult = await createOpportunity(
          buildFormData(confirmDuplicate)
        );
        if (result.needsConfirm?.kind === "duplicate_opportunity") {
          setDuplicateConfirm({
            message: result.needsConfirm.message,
            existingHref: result.needsConfirm.existingHref,
          });
          return;
        }
        if (result.error) {
          setError(result.error);
          return;
        }
        setDuplicateConfirm(null);
        if (result.redirectTo) {
          router.push(result.redirectTo);
          router.refresh();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "提交失败，请重试");
      }
    });
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (mode === "create") {
      submitCreate(false);
      return;
    }

    startTransition(async () => {
      setError(null);
      try {
        const result: ActionResult = await updateOpportunity(
          opportunityId!,
          buildFormData(false)
        );
        if (result.error) {
          setError(result.error);
          return;
        }
        if (result.redirectTo) {
          router.push(result.redirectTo);
          router.refresh();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "提交失败，请重试");
      }
    });
  }

  return (
    <>
    <form onSubmit={handleSubmit} className="max-w-3xl space-y-6">
      {(mode === "create" || mode === "edit") && (
        <div className="space-y-3">
          <Label>主要客户（可选）</Label>
          <p className="text-xs text-muted-foreground">
            可不选主要客户；渠道、第三方等请在下方「关联其他客户」中添加。
          </p>
          {mode === "create" ? (
            <div className="flex gap-4">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="customerModeRadio"
                  checked={customerMode === "existing"}
                  onChange={() => setCustomerMode("existing")}
                />
                选择已有客户
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="customerModeRadio"
                  checked={customerMode === "new"}
                  onChange={() => setCustomerMode("new")}
                />
                新建客户
              </label>
            </div>
          ) : null}
          {mode === "edit" || customerMode === "existing" ? (
            <CustomerSearchSelect
              id="customerId"
              name="customerId"
              label="主要客户"
              value={form.customerId}
              selectedLabel={customerLabel}
              excludeIds={parties.map((p) => p.customerId).filter(Boolean)}
              onValueChange={(customerId, option) => {
                patchForm({ customerId });
                setCustomerLabel(option?.label ?? "");
              }}
            />
          ) : (
            <CustomerFieldsSection
              values={customerDraft}
              onChange={(patch) => setCustomerDraft((prev) => ({ ...prev, ...patch }))}
              sourceOptions={sourceOptions}
              typeOptions={typeOptions}
              gradeOptions={gradeOptions}
              channelGradeOptions={channelGradeOptions}
              showOwnerSelect={showOwnerSelect}
              salesUsers={salesUsers}
            />
          )}
          <DealPartiesEditor
            parties={parties}
            onChange={setParties}
            excludeCustomerIds={form.customerId ? [form.customerId] : []}
          />
        </div>
      )}

      <div className="grid gap-x-4 gap-y-5 md:grid-cols-2">
        <div className={cn(FORM_GRID_CELL, "md:col-span-2")}>
          <Label htmlFor="title" className={FORM_GRID_LABEL}>
            商机名称 *
          </Label>
          <Input
            id="title"
            name="title"
            value={form.title}
            onChange={(e) => patchForm({ title: e.target.value })}
            required
          />
        </div>

        {showOwnerSelect ? (
          <SelectField
            id="ownerId"
            label="负责销售 *"
            name="ownerId"
            options={[
              { value: POOL_OWNER_VALUE, label: "公海池（未分配）" },
              ...(salesUsers ?? []).map((u) => ({ value: u.id, label: u.name })),
            ]}
            value={form.ownerId ?? POOL_OWNER_VALUE}
            onValueChange={(ownerId) => patchForm({ ownerId })}
            className={FORM_GRID_CELL}
            labelClassName={FORM_GRID_LABEL}
          />
        ) : (
          <div className={FORM_GRID_CELL}>
            <Label htmlFor="ownerDisplay" className={FORM_GRID_LABEL}>
              负责销售
            </Label>
            <Input
              id="ownerDisplay"
              value={fixedOwner.name}
              readOnly
              className="bg-muted"
            />
          </div>
        )}

        <div className={cn(FORM_GRID_CELL, amountLocked && "grid-rows-[2.75rem_auto_auto]")}>
          <Label htmlFor="expectedAmount" className={FORM_GRID_LABEL}>
            预计金额 *
          </Label>
          <Input
            id="expectedAmount"
            name="expectedAmount"
            type="number"
            min={0}
            step="0.01"
            value={form.expectedAmount}
            onChange={(e) => patchForm({ expectedAmount: e.target.value })}
            required
            readOnly={amountLocked}
            className={amountLocked ? "bg-muted" : undefined}
          />
          {amountLocked && (
            <p className="text-xs text-muted-foreground">赢单后预计金额不可修改</p>
          )}
        </div>

        <div className={FORM_GRID_CELL}>
          <Label htmlFor="expectedCloseDate" className={FORM_GRID_LABEL}>
            预计签约月份 *
          </Label>
          <Input
            id="expectedCloseDate"
            name="expectedCloseDate"
            type="month"
            value={form.expectedCloseDate}
            onChange={(e) => patchForm({ expectedCloseDate: e.target.value })}
            required
          />
        </div>

        <SelectField
          id="stage"
          label="商机阶段 *"
          name="stage"
          options={withEmptyOption(stageOptions)}
          value={form.stage}
          onValueChange={(stage) => patchForm({ stage })}
          className={FORM_GRID_CELL}
          labelClassName={FORM_GRID_LABEL}
        />

        <OpportunityGradeSelect
          id="grade"
          name="grade"
          label="商机等级"
          value={form.grade}
          onValueChange={(grade) => patchForm({ grade })}
          options={opportunityGradeOptions}
          required
          className={FORM_GRID_CELL}
          labelClassName={FORM_GRID_LABEL}
        />

        <div className={FORM_GRID_CELL}>
          <Label htmlFor="winProbability" className={FORM_GRID_LABEL}>
            赢单概率 (%)
          </Label>
          <Input
            id="winProbability"
            name="winProbability"
            type="number"
            min={0}
            max={100}
            value={form.winProbability}
            onChange={(e) => patchForm({ winProbability: e.target.value })}
          />
        </div>

        <div className={FORM_GRID_CELL}>
          <Label htmlFor="competitor" className={FORM_GRID_LABEL}>
            竞争对手
          </Label>
          <Input
            id="competitor"
            name="competitor"
            value={form.competitor}
            onChange={(e) => patchForm({ competitor: e.target.value })}
          />
        </div>

        <div className={cn(FORM_GRID_CELL, "md:col-span-2")}>
          <Label htmlFor="requirementDesc" className={FORM_GRID_LABEL}>
            需求描述
          </Label>
          <Textarea
            id="requirementDesc"
            name="requirementDesc"
            rows={4}
            value={form.requirementDesc}
            onChange={(e) => patchForm({ requirementDesc: e.target.value })}
            placeholder="描述客户需求、痛点与期望"
          />
        </div>

        <div className={cn(FORM_GRID_CELL, "md:col-span-2")}>
          <Label htmlFor="notes" className={FORM_GRID_LABEL}>
            备注
          </Label>
          <Textarea
            id="notes"
            name="notes"
            rows={3}
            value={form.notes}
            onChange={(e) => patchForm({ notes: e.target.value })}
          />
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <Button type="submit" disabled={pending}>
        {pending ? "提交中…" : submitLabel}
      </Button>
    </form>

    <ConfirmDestructiveDialog
      open={Boolean(duplicateConfirm)}
      title="发现同名商机"
      message={duplicateConfirm?.message ?? ""}
      confirmLabel="仍要新建"
      variant="default"
      pending={pending}
      onCancel={() => setDuplicateConfirm(null)}
      onConfirm={() => submitCreate(true)}
    />
    {duplicateConfirm ? (
      <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
        可先打开{" "}
        <Link
          href={duplicateConfirm.existingHref}
          className="text-primary underline"
        >
          已有商机
        </Link>{" "}
        查看，避免重复录入。
      </p>
    ) : null}
    </>
  );
}
