"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import {
  ErrorBox,
  FormModal,
  Loading,
  Modal,
  type Field,
} from "@/components/ui";
import { useData } from "@/hooks/use-data";
import { labels, send, today } from "@/lib/api";
import { branchOptions, defaultBranch, type Branch } from "@/lib/branches";

type Person = { id: string; name: string };
type Catalog = {
  services: (Person & { active: boolean })[];
  assignees: Person[];
};
type SelectedAssignments = Record<string, string>;
export const caseStampOptions = [
  { value: "NORMAL", label: "VÀNG" },
  { value: "APOSTILLE", label: "APOSTILL" },
];
const casePriorityOptions = ["HIGH", "FAST", "NORMAL", "LOW"].map((value) => ({
  value,
  label: labels[value],
}));
type SavedService = {
  id: string;
  catalog_id: string;
  name: string;
  assignee_id: string | null;
  assignee_name: string | null;
  task_id: string | null;
  task_status: string | null;
  editable: boolean;
  releasable: boolean;
  removable: boolean;
};
export type EditableCase = {
  id: string;
  code: string;
  own_intake: boolean;
  customer_name: string | null;
  customer_phone: string | null;
  customer_email: string | null;
  company_name: string | null;
  company_id: string | null;
  branch: Branch;
  type_name: string | null;
  received_at: string;
  due_at: string;
  submission_due_at: string | null;
  quantity: string | null;
  total_price?: string | null;
  stamp_type: string | null;
  priority: string;
  notes: string | null;
  services: SavedService[];
};
const employeeServices = [
  ["Dịch thuật"],
  ["Công chứng"],
  ["Hợp pháp hóa lãnh sự"],
  ["Hợp pháp hóa đại sứ quán", "Xin dấu đại sứ quán"],
];
const employeeServiceRanks = new Map(
  employeeServices.flatMap((names, index) =>
    names.map((name) => [name, index] as const),
  ),
);
export function compareEmployeeServices(
  first: { name: string },
  second: { name: string },
) {
  return (
    (employeeServiceRanks.get(first.name) ?? employeeServices.length) -
    (employeeServiceRanks.get(second.name) ?? employeeServices.length)
  );
}
const assignmentsFrom = (selected: SelectedAssignments) =>
  Object.entries(selected).map(([catalog_id, assignee]) => ({
    catalog_id,
    assignee_id: assignee || null,
  }));
const intakeServices = (
  catalog: Catalog | undefined,
  employeeIntake: boolean,
) => {
  const active = (catalog?.services ?? []).filter((service) => service.active);
  return employeeIntake
    ? employeeServices.flatMap(([label, ...aliases]) => {
        const service =
          active.find((item) => item.name === label) ??
          active.find((item) => aliases.includes(item.name));
        return service ? [{ ...service, name: label }] : [];
      })
    : active;
};

function AssignmentFields({
  catalog,
  selected,
  setSelected,
  required,
  employeeIntake = false,
  showAssignees = true,
  savedServices = [],
}: {
  catalog?: Catalog;
  selected: SelectedAssignments;
  setSelected: Dispatch<SetStateAction<SelectedAssignments>>;
  required: boolean;
  employeeIntake?: boolean;
  showAssignees?: boolean;
  savedServices?: SavedService[];
}) {
  const standard = intakeServices(catalog, employeeIntake);
  const services = [
    ...standard.flatMap((service): (Person & { saved?: SavedService })[] => {
      const matches = savedServices.filter(
        ({ catalog_id }) => catalog_id === service.id,
      );
      return matches.length
        ? matches.map((saved) => ({ id: saved.id, name: service.name, saved }))
        : [service];
    }),
    ...savedServices
      .filter((saved) => !standard.some(({ id }) => id === saved.catalog_id))
      .map((saved) => ({ id: saved.id, name: saved.name, saved })),
  ];
  const unavailable = catalog
    ? Object.keys(selected).filter((id) => !services.some((s) => s.id === id))
    : [];
  const selectedCount = Object.keys(selected).length;
  return (
    <fieldset
      className="intake-assignments"
      data-hide-assignees={!showAssignees || undefined}
    >
      <legend>
        {employeeIntake ? "Dịch vụ cần làm" : "Công việc cần làm"}
      </legend>
      {services.length > 0 ? (
        <p>
          {!showAssignees
            ? "Tích các dịch vụ cần làm cho hồ sơ."
            : employeeIntake
              ? "Tích dịch vụ cần làm và chọn nhân viên phụ trách."
              : `${required ? "Chọn ít nhất một công việc." : "Chọn công việc nếu cần."} Bạn có thể phân công hoặc để nhân viên tự nhận.`}
        </p>
      ) : (
        <p>
          {catalog
            ? "Không có công việc để chọn."
            : "Đang tải danh mục công việc…"}
        </p>
      )}
      {services.map((service) => {
        const checked = service.id in selected;
        const saved = service.saved;
        const locked = saved && !saved.editable;
        const cannotRemove = saved && (!saved.releasable || !saved.removable);
        const assignee = selected[service.id] ?? "";
        return (
          <div
            key={service.id}
            className="intake-assignment-row"
            data-saved-service={
              Boolean(saved && checked && locked) || undefined
            }
          >
            <label className="intake-service-choice">
              <input
                type="checkbox"
                checked={checked}
                disabled={Boolean(locked || cannotRemove)}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  setSelected((current) => {
                    const next = { ...current };
                    if (enabled) next[service.id] = saved?.assignee_id ?? "";
                    else delete next[service.id];
                    return next;
                  });
                }}
              />
              <span>
                {service.name}
                {(locked || saved?.task_status === "PROCESSING") && (
                  <small className="stage-name">
                    {saved?.task_status === "PROCESSING"
                      ? "Đang xử lý"
                      : "Đã có tiến độ"}
                  </small>
                )}
              </span>
            </label>
            {showAssignees && (
              <select
                aria-label={"Nhân viên phụ trách " + service.name}
                disabled={!checked || Boolean(locked)}
                value={assignee}
                onChange={(event) => {
                  const assignee = event.target.value;
                  setSelected((current) => ({
                    ...current,
                    [service.id]: assignee,
                  }));
                }}
              >
                <option value="" disabled={Boolean(saved && !saved.releasable)}>
                  {locked && saved.assignee_name
                    ? saved.assignee_name
                    : employeeIntake && !saved
                      ? "Chọn nhân viên phụ trách"
                      : "Để nhân viên tự nhận"}
                </option>
                {selected[service.id] &&
                  !catalog?.assignees.some(
                    (person) => person.id === selected[service.id],
                  ) && (
                    <option value={selected[service.id]} disabled>
                      {saved?.assignee_name ??
                        "Nhân viên đã chọn không còn nhận việc"}
                    </option>
                  )}
                {catalog?.assignees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        );
      })}
      {unavailable.map((id) => (
        <div key={id} className="intake-assignment-row">
          <label className="intake-service-choice">
            <input
              type="checkbox"
              checked
              onChange={() => {
                setSelected((current) => {
                  const next = { ...current };
                  delete next[id];
                  return next;
                });
              }}
            />
            {catalog?.services.find((service) => service.id === id)?.name ??
              "Công việc"}{" "}
            (đã ngừng sử dụng)
          </label>
        </div>
      ))}
      {selectedCount > 0 && (
        <small aria-live="polite">Đã chọn {selectedCount} công việc</small>
      )}
    </fieldset>
  );
}

const existingCompanyValue = (dossier?: EditableCase) =>
  dossier?.company_id || (dossier?.company_name ? "existing-company" : "");

function parseTotalPrice(value?: string) {
  if (value === undefined) return undefined;
  const text = value.trim();
  if (!text) return null;
  const amount = text.replaceAll(".", "");
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(text) || amount.length > 14)
    throw new Error("Tổng giá phải là số tiền VND hợp lệ.");
  return amount;
}

function intakeFields(
  employeeIntake: boolean,
  receivedAt: string,
  dossier?: EditableCase,
): Field[] {
  const submissionDate: Field = {
    name: "submission_due_at",
    label: "Ngày nộp dự kiến",
    type: "localized-date",
    required: false,
    value: dossier?.submission_due_at,
  };
  const returnDate: Field = {
    name: "due_at",
    label: employeeIntake ? "Ngày trả dự kiến" : "Hạn hoàn thành",
    type: "localized-date",
    min: employeeIntake ? undefined : receivedAt,
    value: dossier?.due_at ?? (employeeIntake ? undefined : receivedAt),
  };
  return [
    {
      name: "customer_name",
      label: "Tên khách hàng",
      type: "text",
      value: dossier?.customer_name,
    },
    {
      name: "type_name",
      label: "Loại hồ sơ",
      type: "text",
      value: dossier?.type_name,
    },
    {
      name: "company_id",
      label: "Công ty",
      required: false,
      source: "/cases/intake-companies",
      autocomplete: true,
      selectedOption: dossier?.company_name
        ? { id: existingCompanyValue(dossier), name: dossier.company_name }
        : undefined,
    },
    {
      name: "branch",
      label: "Chi nhánh",
      value: dossier?.branch ?? defaultBranch,
      options: branchOptions,
    },
    {
      name: "customer_phone",
      label: "Điện thoại",
      type: "tel",
      required: false,
      value: dossier?.customer_phone,
    },
    {
      name: "customer_email",
      label: "Email",
      type: "email",
      required: false,
      value: dossier?.customer_email,
    },
    {
      name: "quantity",
      label: "Số lượng",
      type: "text",
      required: false,
      value: dossier?.quantity,
    },
    ...(employeeIntake
      ? [
          {
            name: "received_at",
            label: "Ngày tiếp nhận",
            type: "localized-date",
            value: receivedAt,
          },
          submissionDate,
          returnDate,
        ]
      : [returnDate, submissionDate]),
    ...(employeeIntake
      ? [
          {
            name: "total_price",
            label: "Tổng giá (VND)",
            type: "text",
            inputMode: "numeric" as const,
            required: false,
            value: dossier?.total_price,
          },
        ]
      : []),
    ...(employeeIntake
      ? [
          {
            name: "priority",
            label: "Mức ưu tiên",
            value: dossier?.priority ?? "NORMAL",
            options: casePriorityOptions.filter(
              ({ value }) => value !== "LOW" || dossier?.priority === "LOW",
            ),
          },
        ]
      : []),
    {
      name: "stamp_type",
      label: "Loại tem",
      options: caseStampOptions,
      required: false,
      value: dossier?.stamp_type,
    },
    ...(employeeIntake
      ? [
          {
            name: "notes",
            label: "Ghi chú",
            type: "textarea",
            required: false,
            value: dossier?.notes,
            readOnly: dossier?.own_intake === false,
            hint:
              dossier?.own_intake === false
                ? "Ghi chú nội bộ do Admin quản lý."
                : undefined,
          },
        ]
      : []),
  ];
}

export function CaseIntake({
  catalog,
  userId,
  requireAssignments,
  employeeIntake,
  onClose,
}: {
  catalog?: Catalog;
  userId: string;
  requireAssignments: boolean;
  employeeIntake: boolean;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<SelectedAssignments>({});
  const receivedAt = today();
  const selfAssignee =
    employeeIntake && catalog?.assignees.some(({ id }) => id === userId)
      ? userId
      : undefined;
  return (
    <FormModal
      title={employeeIntake ? "Tải hồ sơ lên" : "Tiếp nhận hồ sơ"}
      onClose={onClose}
      submitLabel={employeeIntake ? "Tạo hồ sơ" : "Lưu thay đổi"}
      fields={intakeFields(employeeIntake, receivedAt)}
      onSubmit={async (data) => {
        const {
          customer_name,
          customer_phone,
          customer_email,
          company_id,
          received_at = receivedAt,
          total_price,
          ...dossierFields
        } = data;
        const customerName = customer_name.trim();
        const typeName = dossierFields.type_name.trim();
        if (!customerName) throw new Error("Nhập tên khách hàng.");
        if (!typeName) throw new Error("Nhập loại hồ sơ.");
        if (dossierFields.due_at < received_at)
          throw new Error("Ngày trả dự kiến không được trước ngày tiếp nhận.");
        const assignments = assignmentsFrom(selected).map((assignment) =>
          selfAssignee ? { ...assignment, assignee_id: selfAssignee } : assignment,
        );
        if (requireAssignments && !assignments.length)
          throw new Error("Chọn ít nhất một công việc cho hồ sơ.");
        const dossier = await send("/cases", {
          ...dossierFields,
          total_price: parseTotalPrice(total_price),
          company_id: company_id || undefined,
          customer: {
            name: customerName,
            phone: customer_phone.trim(),
            email: customer_email.trim(),
          },
          type_name: typeName,
          owner_id: userId,
          received_at,
          assignments,
        });
        window.location.assign(
          `/cases/${dossier.id}${employeeIntake ? "?tab=documents" : ""}`,
        );
      }}
    >
      {employeeIntake && (
        <p>Sau khi tạo hồ sơ, tải giấy tờ lên trong mục Tài liệu.</p>
      )}
      <AssignmentFields
        catalog={catalog}
        selected={selected}
        setSelected={setSelected}
        required={requireAssignments}
        employeeIntake={employeeIntake}
        showAssignees={!employeeIntake}
      />
    </FormModal>
  );
}

export function CaseIntakeEdit({
  dossier,
  catalog,
  onSaved,
  onClose,
}: {
  dossier: Pick<EditableCase, "id" | "code">;
  catalog?: Catalog;
  onSaved: () => void;
  onClose: () => void;
}) {
  const intake = useData<EditableCase>(`/cases/${dossier.id}/intake`);
  const title = `Chỉnh sửa hồ sơ ${dossier.code}`;
  if (intake.loading || !intake.data || intake.error) {
    return (
      <Modal title={title} onClose={onClose}>
        {intake.error ? (
          <ErrorBox error={intake.error} retry={intake.reload} />
        ) : (
          <Loading />
        )}
      </Modal>
    );
  }

  return (
    <SavedIntakeForm
      title={title}
      saved={intake.data}
      catalog={catalog}
      onSaved={onSaved}
      onClose={onClose}
    />
  );
}

function SavedIntakeForm({
  title,
  saved,
  catalog,
  onSaved,
  onClose,
}: {
  title: string;
  saved: EditableCase;
  catalog?: Catalog;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<SelectedAssignments>(() =>
    Object.fromEntries(
      saved.services.map((service) => [service.id, service.assignee_id ?? ""]),
    ),
  );
  return (
    <FormModal
      title={title}
      fields={intakeFields(true, saved.received_at, saved)}
      onSubmit={async (data) => {
        const {
          customer_name,
          customer_phone,
          customer_email,
          company_id,
          type_name,
          branch,
          received_at,
          due_at,
          submission_due_at,
          quantity,
          total_price,
          stamp_type,
          priority,
          notes,
        } = data;
        const customer = {
          name: customer_name.trim(),
          phone: customer_phone.trim(),
          email: customer_email.trim(),
        };
        if (!customer.name) throw new Error("Nhập tên khách hàng.");
        if (due_at < received_at)
          throw new Error("Ngày trả dự kiến không được trước ngày tiếp nhận.");
        const customerChanged =
          customer.name !== (saved.customer_name ?? "") ||
          customer.phone !== (saved.customer_phone ?? "") ||
          customer.email !== (saved.customer_email ?? "");
        const savedIds = new Set(saved.services.map(({ id }) => id));
        const assignments = assignmentsFrom(selected).filter(
          ({ catalog_id }) => !savedIds.has(catalog_id),
        );
        const service_changes = saved.services.flatMap((service) => {
          const remove = !(service.id in selected);
          const assignee_id = selected[service.id] || null;
          if (!remove && assignee_id === service.assignee_id) return [];
          return [
            {
              service_id: service.id,
              task_id: service.task_id,
              previous_assignee_id: service.assignee_id,
              assignee_id,
              remove,
            },
          ];
        });
        await send(
          `/cases/${saved.id}`,
          {
            customer: customerChanged ? customer : undefined,
            company_id:
              company_id !== existingCompanyValue(saved)
                ? company_id || null
                : undefined,
            type_name,
            branch,
            received_at,
            due_at,
            submission_due_at,
            quantity,
            total_price: parseTotalPrice(total_price),
            stamp_type,
            priority,
            notes: saved.own_intake ? notes : undefined,
            assignments,
            service_changes,
          },
          "PATCH",
        );
        onSaved();
      }}
      onClose={onClose}
    >
      <AssignmentFields
        catalog={catalog}
        selected={selected}
        setSelected={setSelected}
        required={false}
        employeeIntake
        savedServices={saved.services}
      />
    </FormModal>
  );
}
