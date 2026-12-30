"use client";
import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Plus,
  FolderOpen,
  CalendarDays,
  UserRound,
  Download,
  Upload,
  Printer,
  Pencil,
  CheckCircle2,
  FileText,
} from "lucide-react";
import { api, apiPath, send, vnd, day, today, labels } from "@/lib/api";
import { branchLabels, branchOptions, type Branch } from "@/lib/branches";
import { useData } from "@/hooks/use-data";
import { useAuth } from "@/components/shell";
import { TaskActions } from "./task-report";
import { CaseIntakeEdit, caseStampOptions } from "./case-intake";
import {
  PageTitle,
  Loading,
  ErrorBox,
  Empty,
  Badge,
  Table,
  FormModal,
  Modal,
  type Field,
} from "@/components/ui";
const opts = (r: any[] = []) => r.map((x) => ({ value: x.id, label: x.name }));
const statuses = (s: string[]) =>
  s.map((x) => ({ value: x, label: labels[x] }));
type FormConfig = {
  title: string;
  fields: Field[];
  description?: string;
  submitLabel?: string;
  submit: (d: any) => Promise<any>;
};
export function CaseDetail({
  id,
  initialDocuments,
}: {
  id: string;
  initialDocuments: boolean;
}) {
  const { can, user } = useAuth();
  const data = useData("/cases/" + id),
    catalog = useData("/catalog"),
    financial = useData(can("finance.read") ? "/finance/" + id : null);
  const [tab, setTab] = useState(initialDocuments ? "documents" : "overview"),
    [form, setForm] = useState<FormConfig | null>(null),
    [editingIntake, setEditingIntake] = useState(false),
    [payment, setPayment] = useState<"payments" | "refunds" | null>(null),
    [taskHistory, setTaskHistory] = useState<string | null>(null);
  const history = useData(
    taskHistory ? "/tasks/" + taskHistory + "/history" : null,
  );
  const refresh = () => {
    data.reload();
    financial.reload();
  };
  if (data.error) return <ErrorBox error={data.error} retry={data.reload} />;
  if (data.loading || !data.data) return <Loading />;
  const c = data.data,
    s = financial.data?.services || [],
    tot = financial.data?.totals;
  const archivedFrom =
    c.status === "ARCHIVED"
      ? c.history.find(
          (entry: { new_status: string }) => entry.new_status === "ARCHIVED",
        )?.old_status
      : null;
  const canRestore =
    can("cases.write") &&
    ["PREPARING", "PROCESSING", "WAITING", "COMPLETED", "CANCELLED"].includes(
      archivedFrom,
    );
  const stampLabel = caseStampOptions.find(
    (option) => option.value === c.stamp_type,
  )?.label;
  const employee = user.adminLevel === 0;
  const ownIntake =
    employee &&
    can("cases.intake") &&
    c.created_by === user.id &&
    !["COMPLETED", "CANCELLED", "ARCHIVED"].includes(c.status);
  const canEditIntake =
    ownIntake ||
    (employee &&
      can("cases.intake") &&
      c.coordinator_intake &&
      ["PREPARING", "PROCESSING", "WAITING"].includes(c.status));
  const canUpload =
    can("files.write") && (!employee || ownIntake || c.tasks.length > 0);
  const serviceField = {
    name: "service_id",
    label: "Dịch vụ trong hồ sơ",
    options: opts(c.services),
  };
  const newTask = (serviceId?: string) =>
    setForm({
      title: "Giao đầu việc",
      fields: [
        { ...serviceField, value: serviceId },
        { name: "title", label: "Tên đầu việc" },
        {
          name: "assignee_id",
          label: "Người thực hiện",
          options: opts(catalog.data?.assignees),
        },
        {
          name: "start_at",
          label: "Ngày bắt đầu",
          type: "date",
          value: today(),
        },
        { name: "due_at", label: "Hạn xử lý", type: "date", value: c.due_at },
        {
          name: "priority",
          label: "Độ ưu tiên",
          options: statuses(["HIGH", "FAST", "NORMAL", "LOW"]),
          value: "NORMAL",
        },
        {
          name: "description",
          label: "Mô tả công việc",
          type: "textarea",
          required: false,
        },
      ],
      submit: (d) => send("/tasks", { ...d, case_id: id }),
    });
  const upload = (attachment?: {
    document_key: string;
    task_id: string | null;
    service_id: string | null;
    category: string;
  }) =>
    setForm({
      title: attachment ? "Tải phiên bản tài liệu mới" : "Thêm tài liệu hồ sơ",
      fields: [
        {
          name: "file",
          label: "Tệp PDF / PNG / JPEG",
          type: "file",
          hint: "Tối đa 10 MB. Tệp được lưu riêng tư.",
        },
        {
          name: "category",
          label: "Phân loại giấy tờ",
          value: attachment?.category || "Giấy tờ hồ sơ",
        },
        ...(!employee
          ? [
              {
                ...serviceField,
                value: attachment?.service_id ?? undefined,
                required: false,
              },
            ]
          : []),
        ...(!employee || (!attachment && c.tasks.length > 0)
          ? [
              {
                name: "task_id",
                label: "Liên kết đầu việc",
                required: employee && !ownIntake,
                value: attachment?.task_id ?? undefined,
                options: c.tasks.map((t: any) => ({
                  value: t.id,
                  label: t.title,
                })),
              },
            ]
          : []),
      ],
      submit: async (d) => {
        const body = new FormData();
        body.set("case_id", id);
        if (attachment) {
          body.set("document_key", attachment.document_key);
          if (employee && attachment.task_id)
            body.set("task_id", attachment.task_id);
        }
        Object.entries(d).forEach(([k, v]) => {
          if (v) body.set(k, v as any);
        });
        await api("/files", { method: "POST", body });
      },
    });
  return (
    <>
      <Link className="back-link" href="/cases">
        <ArrowLeft size={17} />
        Danh sách hồ sơ
      </Link>
      <PageTitle
        eyebrow={"HỒ SƠ / " + c.code}
        title={c.customer_name || c.company_name || c.code}
        description={[
          c.type_name,
          c.customer_name && c.company_name,
          (c.customer_name || c.company_name) && c.code,
          c.branch && `Chi nhánh ${branchLabels[c.branch as Branch]}`,
          `Tiếp nhận ${day(c.received_at)}`,
        ]
          .filter(Boolean)
          .join(" · ")}
        action={
          <div className="row-actions">
            {canRestore && (
              <button
                type="button"
                className="btn"
                onClick={() =>
                  setForm({
                    title: `Khôi phục hồ sơ ${c.code}`,
                    fields: [],
                    description: "Hồ sơ sẽ trở lại danh sách với trạng thái trước khi xóa.",
                    submitLabel: "Khôi phục hồ sơ",
                    submit: () =>
                      send(`/cases/${id}/status`, {
                        status: archivedFrom,
                        reason: "Khôi phục từ lưu trữ",
                      }),
                  })
                }
              >
                Khôi phục hồ sơ
              </button>
            )}
            <button className="btn secondary" onClick={() => window.print()}>
              <Printer size={17} />
              In hồ sơ / báo giá
            </button>
          </div>
        }
      />
      <div className="case-summary panel">
        <div>
          <span className="file-icon">
            <FolderOpen />
          </span>
          <div>
            <small>Trạng thái hồ sơ</small>
            <Badge value={c.status} />
          </div>
        </div>
        <div>
          <UserRound size={20} />
          <div>
            <small>Người phụ trách</small>
            <strong>{c.owner_name}</strong>
          </div>
        </div>
        <div>
          <CalendarDays size={20} />
          <div>
            <small>Ngày trả dự kiến</small>
            <strong
              className={
                c.due_at < today() && c.status !== "COMPLETED"
                  ? "danger-text"
                  : ""
              }
            >
              {day(c.due_at)}
            </strong>
            {c.submission_due_at && (
              <>
                <small>Ngày nộp dự kiến</small>
                <strong>{day(c.submission_due_at)}</strong>
              </>
            )}
          </div>
        </div>
        <div>
          <CheckCircle2 size={20} />
          <div>
            <small>Giai đoạn / Ưu tiên</small>
            <strong>
              {c.stage} · {labels[c.priority]}
            </strong>
            {c.quantity && (
              <>
                <small>Số lượng</small>
                <strong>{c.quantity}</strong>
              </>
            )}
            {stampLabel && (
              <>
                <small>Loại tem</small>
                <strong>{stampLabel}</strong>
              </>
            )}
            {c.total_price != null && (
              <>
                <small>Tổng giá</small>
                <strong>{vnd(c.total_price)}</strong>
              </>
            )}
          </div>
        </div>
        {canEditIntake && (
          <button
            type="button"
            className="icon-btn"
            aria-label="Sửa thông tin hồ sơ"
            onClick={() => setEditingIntake(true)}
          >
            <Pencil size={18} />
          </button>
        )}
        {can("cases.write") && (
          <button
            className="icon-btn"
            aria-label="Sửa thông tin hồ sơ"
            onClick={() =>
              setForm({
                title: "Sửa thông tin hồ sơ",
                fields: [
                  ...(user.adminLevel === 1
                    ? [
                        {
                          name: "branch",
                          label: "Chi nhánh",
                          options: branchOptions,
                          value: c.branch,
                        },
                      ]
                    : []),
                  {
                    name: "company_name",
                    label: "Công ty",
                    required: false,
                    value: c.company_name,
                  },
                  {
                    name: "owner_id",
                    label: "Người phụ trách",
                    options: opts(catalog.data?.employees),
                    value: c.owner_id,
                  },
                  {
                    name: "due_at",
                    label: "Ngày trả dự kiến",
                    type: "date",
                    value: c.due_at,
                  },
                  {
                    name: "submission_due_at",
                    label: "Ngày nộp dự kiến",
                    type: "date",
                    required: false,
                    value: c.submission_due_at,
                  },
                  {
                    name: "quantity",
                    label: "Số lượng",
                    type: "text",
                    required: false,
                    value: c.quantity,
                  },
                  {
                    name: "stamp_type",
                    label: "Loại tem",
                    options: caseStampOptions,
                    required: false,
                    value: c.stamp_type,
                  },
                  { name: "stage", label: "Giai đoạn", value: c.stage },
                  {
                    name: "priority",
                    label: "Độ ưu tiên",
                    options: statuses(["HIGH", "FAST", "NORMAL", "LOW"]),
                    value: c.priority,
                  },
                  {
                    name: "notes",
                    label: "Ghi chú",
                    type: "textarea",
                    required: false,
                    value: c.notes,
                  },
                ],
                submit: (d) => send("/cases/" + id, d, "PATCH"),
              })
            }
          >
            <Pencil size={18} />
          </button>
        )}
      </div>
      {editingIntake && canEditIntake && (
        <CaseIntakeEdit
          dossier={c}
          catalog={catalog.data}
          onSaved={refresh}
          onClose={() => setEditingIntake(false)}
        />
      )}
      {c.notes && (
        <div className="case-notes">
          <strong>Ghi chú hồ sơ</strong>
          <p>{c.notes}</p>
        </div>
      )}
      {c.employee_notes && (
        <div className="case-notes">
          <strong>Ghi chú của nhân viên</strong>
          <p>{c.employee_notes}</p>
        </div>
      )}
      <div className="tabs">
        {[
          { key: "overview", label: "Dịch vụ & công việc" },
          { key: "documents", label: `Tài liệu (${c.attachments.length})` },
          ...(can("finance.read")
            ? [{ key: "finance", label: "Tài chính & chi phí" }]
            : []),
          { key: "history", label: "Lịch sử hồ sơ" },
        ].map((t) => (
          <button
            className={tab === t.key ? "active" : ""}
            key={t.key}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "overview" && (
        <>
          <div className="section-toolbar">
            <h2>
              Dịch vụ trong hồ sơ{" "}
              <span className="count-label">{c.services.length}</span>
            </h2>
            <div className="row-actions">
              {can("tasks.assign") && c.services.length > 0 && (
                <button className="btn secondary" onClick={() => newTask()}>
                  <Plus size={17} />
                  Giao đầu việc
                </button>
              )}
              {can("cases.write") && (
                <button
                  className="btn"
                  onClick={() =>
                    setForm({
                      title: "Thêm dịch vụ",
                      fields: [
                        {
                          name: "catalog_id",
                          label: "Dịch vụ",
                          options: opts(
                            catalog.data?.services.filter((s: any) => s.active),
                          ),
                        },
                        {
                          name: "price",
                          label: "Phí dịch vụ (VND)",
                          type: "number",
                        },
                        {
                          name: "discount",
                          label: "Giảm giá (VND)",
                          type: "number",
                          value: "0",
                        },
                        {
                          name: "owner_id",
                          label: "Người phụ trách",
                          options: opts(catalog.data?.employees),
                          value: c.owner_id,
                        },
                        {
                          name: "due_at",
                          label: "Hạn xử lý",
                          type: "date",
                          value: c.due_at,
                        },
                      ],
                      submit: (d) => send("/cases/" + id + "/services", d),
                    })
                  }
                >
                  <Plus size={17} />
                  Thêm dịch vụ
                </button>
              )}
            </div>
          </div>
          {c.services.length ? (
            c.services.map((service: any) => (
              <section className="panel service-panel" key={service.id}>
                <div className="service-head">
                  <div>
                    <span className="service-icon">
                      <FileText size={22} />
                    </span>
                    <div>
                      <h2>{service.name}</h2>
                      <small>Hạn xử lý {day(service.due_at)}</small>
                      <div>
                        <Badge value={service.status} />
                      </div>
                    </div>
                  </div>
                  {can("cases.write") && (
                    <button
                      className="btn secondary small"
                      onClick={() =>
                        setForm({
                          title: "Trạng thái dịch vụ",
                          fields: [
                            {
                              name: "status",
                              label: "Trạng thái",
                              options: statuses([
                                "WAITING",
                                "PROCESSING",
                                "COMPLETED",
                              ]),
                              value: service.status,
                            },
                            {
                              name: "reason",
                              label: "Lý do thay đổi",
                              type: "textarea",
                            },
                          ],
                          submit: (d) =>
                            send(
                              "/cases/" +
                                id +
                                "/services/" +
                                service.id +
                                "/status",
                              d,
                            ),
                        })
                      }
                    >
                      Trạng thái dịch vụ
                    </button>
                  )}
                  {(can("finance.read") || can("cases.write")) && (
                    <div className="service-price">
                      <span>Phí sau giảm giá</span>
                      <strong>
                        {vnd(
                          BigInt(service.price) - BigInt(service.discount) + "",
                        )}
                      </strong>
                    </div>
                  )}
                  {can("tasks.assign") && (
                    <button
                      className="btn secondary small"
                      onClick={() => newTask(service.id)}
                    >
                      Thêm đầu việc
                    </button>
                  )}
                </div>
                {c.tasks.filter((t: any) => t.service_id === service.id)
                  .length ? (
                  <Table
                    headers={[
                      "Đầu việc",
                      "Người phụ trách",
                      "Hạn xử lý",
                      "Trạng thái",
                      "",
                    ]}
                  >
                    {c.tasks
                      .filter((t: any) => t.service_id === service.id)
                      .map((t: any) => (
                        <tr key={t.id}>
                          <td>
                            <button
                              className="text-btn customer-link"
                              onClick={() => setTaskHistory(t.id)}
                            >
                              {t.title}
                            </button>
                            <small className="stage-name">
                              {t.notes || t.description}
                            </small>
                          </td>
                          <td>{t.assignee_name}</td>
                          <td>{day(t.due_at)}</td>
                          <td>
                            <Badge value={t.status} />
                            {t.decline_reason ? (
                              <small className="stage-name">
                                Lý do: {t.decline_reason}
                              </small>
                            ) : (
                              <small className="stage-name">
                                Tiến độ {t.progress || 0}%
                              </small>
                            )}
                          </td>
                          <td>
                            <TaskActions task={t} onSaved={data.reload} />
                            {can("tasks.assign") &&
                              (can("tasks.assign") ||
                                t.assignee_id === user.id) && (
                                <button
                                  className="btn secondary small"
                                  onClick={() =>
                                    setForm({
                                      title:
                                        t.status === "DECLINED"
                                          ? "Giao lại đầu việc"
                                          : "Cập nhật đầu việc",
                                      fields: [
                                        ...(user.adminLevel === 1 &&
                                        t.status !== "DECLINED"
                                          ? [
                                              {
                                                name: "status",
                                                label: "Trạng thái",
                                                options: statuses([
                                                  "WAITING",
                                                  "PROCESSING",
                                                  "COMPLETED",
                                                ]),
                                                value: t.status,
                                              },
                                            ]
                                          : []),
                                        ...(can("tasks.assign")
                                          ? [
                                              {
                                                name: "assignee_id",
                                                label: "Người thực hiện",
                                                options: opts(
                                                  catalog.data?.assignees,
                                                ),
                                                value:
                                                  t.status === "DECLINED"
                                                    ? ""
                                                    : t.assignee_id,
                                              },
                                              {
                                                name: "due_at",
                                                label: "Hạn xử lý",
                                                type: "date",
                                                value: t.due_at,
                                              },
                                            ]
                                          : []),
                                        ...(user.adminLevel === 1
                                          ? [
                                              {
                                                name: "notes",
                                                label: "Ghi chú",
                                                type: "textarea",
                                                required: false,
                                                value: t.notes,
                                              },
                                            ]
                                          : []),
                                      ],
                                      submit: (d) =>
                                        send("/tasks/" + t.id, d, "PATCH"),
                                    })
                                  }
                                >
                                  {t.status === "DECLINED"
                                    ? "Giao lại"
                                    : "Cập nhật"}
                                </button>
                              )}
                          </td>
                        </tr>
                      ))}
                  </Table>
                ) : (
                  <Empty text="Dịch vụ chưa có đầu việc" />
                )}
              </section>
            ))
          ) : (
            <Empty text="Hồ sơ chưa có dịch vụ" />
          )}
        </>
      )}
      {tab === "documents" && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Tài liệu hồ sơ</h2>
              <p>
                Tài liệu riêng tư · Kiểm tra quyền mỗi lần tải · Giữ các phiên
                bản
              </p>
            </div>
            {canUpload && (
              <button className="btn" onClick={() => upload()}>
                <Upload size={17} />
                Tải tài liệu lên
              </button>
            )}
          </div>
          {c.attachments.length ? (
            <Table
              headers={[
                "Tên tài liệu",
                "Phân loại",
                "Phiên bản",
                "Trạng thái",
                "Ngày tải",
                "",
              ]}
            >
              {c.attachments.map((a: any) => (
                <tr key={a.id}>
                  <td>
                    <strong>{a.name}</strong>
                    <small className="stage-name">
                      {(a.size / 1024).toFixed(1)} KB
                    </small>
                  </td>
                  <td>{a.category}</td>
                  <td>v{a.version}</td>
                  <td>
                    <Badge value={a.status} />
                  </td>
                  <td>{day(a.created_at)}</td>
                  <td>
                    <div className="row-actions">
                      <a
                        className="icon-btn"
                        aria-label={"Tải " + a.name}
                        href={apiPath(`/files/${a.id}/download`)}
                      >
                        <Download size={18} />
                      </a>
                      {canUpload &&
                        (!employee ||
                          a.task_id ||
                          (ownIntake &&
                            !a.service_id &&
                            a.uploaded_by === user.id)) && (
                          <button
                            className="btn secondary small"
                            onClick={() => upload(a)}
                          >
                            Phiên bản mới
                          </button>
                        )}
                      {can("files.write") &&
                        (!employee ||
                          (a.task_id && a.uploaded_by === user.id)) && (
                          <button
                            className="icon-btn"
                            aria-label="Cập nhật trạng thái tài liệu"
                            onClick={() =>
                              setForm({
                                title: "Kiểm tra tài liệu",
                                fields: [
                                  {
                                    name: "status",
                                    label: "Trạng thái",
                                    options: statuses([
                                      "MISSING",
                                      "RECEIVED",
                                      "REVIEW",
                                      "VALID",
                                      "INVALID",
                                    ]),
                                    value: a.status,
                                  },
                                ],
                                submit: (d) =>
                                  send("/files/" + a.id, d, "PATCH"),
                              })
                            }
                          >
                            <Pencil size={16} />
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty text="Chưa có tài liệu" />
          )}
        </section>
      )}
      {tab === "finance" && (
        <>
          {financial.error ? (
            <ErrorBox error={financial.error} />
          ) : financial.loading ? (
            <Loading />
          ) : (
            <>
              <div className="metrics-strip">
                {[
                  ["Phí phải thu", tot?.receivable],
                  ["Doanh thu ghi nhận", tot?.revenue],
                  ["Đã thu ròng", tot?.net_collected],
                  ["Công nợ", tot?.debt],
                  ["Hoa hồng đã duyệt", tot?.commission],
                  ["Lợi nhuận sau chia", tot?.net_profit],
                ].map(([name, v]) => (
                  <div key={name}>
                    <span>{name}</span>
                    <strong>{vnd(v)}</strong>
                  </div>
                ))}
              </div>
              <div className="section-toolbar">
                <h2>Chi phí và phân chia theo dịch vụ</h2>
                <div className="row-actions">
                  {can("finance.write") && (
                    <>
                      <button
                        className="btn secondary"
                        onClick={() => setPayment("refunds")}
                      >
                        Hoàn tiền
                      </button>
                      <button
                        className="btn"
                        onClick={() => setPayment("payments")}
                      >
                        <Plus size={17} />
                        Ghi nhận thu tiền
                      </button>
                    </>
                  )}
                </div>
              </div>
              {s.map((service: any) => (
                <section className="panel service-finance" key={service.id}>
                  <div className="service-finance-head">
                    <h2>{service.name}</h2>
                    {[
                      ["Phí thu khách", service.receivable],
                      ["Doanh thu", service.revenue],
                      ["Giá vốn", service.cost],
                      ["Lợi nhuận sau chia", service.net_profit],
                    ].map(([label, value]) => (
                      <div key={label}>
                        <span>{label}</span>
                        <strong>{vnd(value)}</strong>
                      </div>
                    ))}
                    {can("finance.write") && (
                      <button
                        className="icon-btn"
                        aria-label={"Sửa phí và giá vốn " + service.name}
                        onClick={() =>
                          setForm({
                            title: "Điều chỉnh báo giá và giá vốn",
                            fields: [
                              {
                                name: "price",
                                label: "Phí dịch vụ (VND)",
                                type: "number",
                                value: service.price,
                              },
                              {
                                name: "discount",
                                label: "Giảm giá (VND)",
                                type: "number",
                                value: service.discount,
                              },
                              {
                                name: "cost",
                                label: "Giá vốn (VND)",
                                type: "number",
                                value: service.cost,
                              },
                              {
                                name: "reason",
                                label: "Lý do điều chỉnh",
                                type: "textarea",
                              },
                            ],
                            submit: (d) =>
                              send(
                                "/finance/services/" + service.id,
                                d,
                                "PATCH",
                              ),
                          })
                        }
                      >
                        <Pencil size={17} />
                      </button>
                    )}
                  </div>
                  <div className="service-finance-body">
                    <div>
                      <h3>Chi phí trực tiếp</h3>
                      {financial.data.expenses
                        .filter((e: any) => e.service_id === service.id)
                        .map((e: any) => (
                          <div className="cost-row" key={e.id}>
                            <span>
                              {e.title}
                              <small>
                                {e.included_in_cost
                                  ? "Đã nằm trong giá vốn"
                                  : "Ngoài giá vốn"}{" "}
                                · {day(e.incurred_at)}
                              </small>
                            </span>
                            <strong>{vnd(e.amount)}</strong>
                            <Badge value={e.status} />
                            {can("finance.approve") &&
                              ["PENDING", "APPROVED"].includes(e.status) && (
                                <button
                                  className="btn secondary small"
                                  onClick={() =>
                                    setForm({
                                      title: "Duyệt chi phí",
                                      fields: [
                                        {
                                          name: "status",
                                          label: "Trạng thái",
                                          options: statuses(
                                            e.status === "PENDING"
                                              ? ["APPROVED", "REJECTED"]
                                              : ["PAID"],
                                          ),
                                        },
                                        {
                                          name: "reason",
                                          label: "Lý do",
                                          type: "textarea",
                                        },
                                      ],
                                      submit: (d) =>
                                        send(
                                          "/expenses/" + e.id + "/status",
                                          d,
                                        ),
                                    })
                                  }
                                >
                                  Xử lý
                                </button>
                              )}
                          </div>
                        ))}
                      {can("finance.write") && (
                        <button
                          className="text-btn"
                          onClick={() =>
                            setForm({
                              title: "Ghi nhận chi phí",
                              fields: [
                                { name: "title", label: "Tên chi phí" },
                                {
                                  name: "category_id",
                                  label: "Loại chi phí",
                                  options: opts(
                                    catalog.data?.expenseCategories,
                                  ),
                                  required: false,
                                },
                                {
                                  name: "amount",
                                  label: "Số tiền (VND)",
                                  type: "number",
                                  min: "1",
                                },
                                {
                                  name: "included_in_cost",
                                  label: "Khoản này đã nằm trong giá vốn",
                                  type: "checkbox",
                                  required: false,
                                },
                                {
                                  name: "incurred_at",
                                  label: "Ngày phát sinh",
                                  type: "date",
                                  value: today(),
                                },
                                {
                                  name: "payee",
                                  label: "Nhà cung cấp / Người nhận",
                                  required: false,
                                },
                                {
                                  name: "reference",
                                  label: "Mã chứng từ duy nhất",
                                },
                              ],
                              submit: (d) =>
                                send("/finance/" + id + "/expenses", {
                                  ...d,
                                  category_id: d.category_id || undefined,
                                  service_id: service.id,
                                }),
                            })
                          }
                        >
                          + Thêm chi phí
                        </button>
                      )}
                    </div>
                    <div>
                      <h3>Đối chiếu dịch vụ</h3>
                      {[
                        ["Đã thu ròng", service.net_collected],
                        ["Còn phải thu", service.debt],
                        ["Chi phí ngoài giá vốn đã duyệt", service.expense],
                        ["Hoa hồng đã duyệt", service.commission],
                        ["Lợi nhuận gộp", service.gross_profit],
                      ].map(([label, v]) => (
                        <div className="reconcile-row" key={label}>
                          <span>{label}</span>
                          <strong>{vnd(v)}</strong>
                        </div>
                      ))}
                      {can("finance.write") && (
                        <button
                          className="text-btn"
                          onClick={() =>
                            setForm({
                              title: "Ghi nhận / điều chỉnh doanh thu",
                              fields: [
                                {
                                  name: "amount",
                                  label: "Số tiền doanh thu (VND)",
                                  type: "number",
                                  min: "-99999999999999",
                                  hint: "Số âm để đảo một phần doanh thu, bắt buộc có lý do.",
                                },
                                {
                                  name: "recognized_at",
                                  label: "Ngày ghi nhận",
                                  type: "date",
                                  value: today(),
                                },
                                {
                                  name: "reference",
                                  label: "Mã bút toán duy nhất",
                                },
                                {
                                  name: "reason",
                                  label: "Căn cứ ghi nhận",
                                  type: "textarea",
                                },
                              ],
                              submit: (d) =>
                                send("/finance/" + id + "/revenue", {
                                  ...d,
                                  service_id: service.id,
                                }),
                            })
                          }
                        >
                          + Ghi nhận doanh thu
                        </button>
                      )}
                    </div>
                  </div>
                </section>
              ))}
              <section className="panel">
                <div className="panel-head">
                  <h2>Lịch sử thu tiền</h2>
                </div>
                {financial.data.payments.length ? (
                  <Table
                    headers={[
                      "Phiếu thu",
                      "Ngày thu",
                      "Phương thức",
                      "Tham chiếu",
                      "Số tiền",
                      "Người ghi nhận",
                    ]}
                  >
                    {financial.data.payments.map((p: any) => (
                      <tr key={p.id}>
                        <td>
                          <strong>{p.code}</strong>
                        </td>
                        <td>{day(p.paid_at)}</td>
                        <td>{labels[p.method]}</td>
                        <td>{p.reference}</td>
                        <td className="money">{vnd(p.amount)}</td>
                        <td>{p.actor_name}</td>
                      </tr>
                    ))}
                  </Table>
                ) : (
                  <Empty text="Chưa có khoản thu" />
                )}
              </section>
              {financial.data.refunds.length > 0 && (
                <section className="panel">
                  <div className="panel-head">
                    <h2>Lịch sử hoàn tiền</h2>
                  </div>
                  <Table
                    headers={["Tham chiếu", "Ngày hoàn", "Lý do", "Số tiền"]}
                  >
                    {financial.data.refunds.map((r: any) => (
                      <tr key={r.id}>
                        <td>{r.reference}</td>
                        <td>{day(r.refunded_at)}</td>
                        <td>{r.reason}</td>
                        <td>{vnd(r.amount)}</td>
                      </tr>
                    ))}
                  </Table>
                </section>
              )}
              <section className="panel">
                <div className="panel-head">
                  <h2>Bút toán doanh thu</h2>
                </div>
                <Table
                  headers={[
                    "Dịch vụ",
                    "Ngày ghi nhận",
                    "Tham chiếu",
                    "Căn cứ",
                    "Số tiền",
                  ]}
                >
                  {financial.data.revenueEntries.map((r: any) => (
                    <tr key={r.id}>
                      <td>{r.service_name}</td>
                      <td>{day(r.recognized_at)}</td>
                      <td>{r.reference}</td>
                      <td>{r.reason}</td>
                      <td>{vnd(r.amount)}</td>
                    </tr>
                  ))}
                </Table>
              </section>
            </>
          )}
        </>
      )}
      {tab === "history" && (
        <section className="panel history-panel">
          <h2>Lịch sử trạng thái hồ sơ</h2>
          {c.history.map((h: any) => (
            <div className="history-item" key={h.id}>
              <strong>
                {h.actor_name} · {day(h.created_at)}
              </strong>
              <div>
                {h.old_status && <Badge value={h.old_status} />}{" "}
                <Badge value={h.new_status} />
              </div>
              <p>{h.reason}</p>
            </div>
          ))}
        </section>
      )}
      {form && (
        <FormModal
          title={form.title}
          fields={form.fields}
          submitLabel={form.submitLabel}
          onSubmit={async (d) => {
            await form.submit(d);
            refresh();
          }}
          onClose={() => setForm(null)}
        >
          {form.description && <p>{form.description}</p>}
        </FormModal>
      )}
      {payment && financial.data && (
        <AllocationModal
          mode={payment}
          id={id}
          services={s}
          payments={financial.data.payments}
          onClose={() => setPayment(null)}
          onSaved={refresh}
        />
      )}
      {taskHistory && (
        <Modal title="Lịch sử đầu việc" onClose={() => setTaskHistory(null)}>
          {history.loading ? (
            <Loading />
          ) : history.error ? (
            <ErrorBox error={history.error} />
          ) : (
            history.data?.map((h: any) => (
              <div key={h.id} className="history-item">
                <strong>
                  {h.actor_name} · {day(h.created_at)}
                </strong>
                <p>
                  {labels[h.old_status] || "Khởi tạo"} → {labels[h.new_status]}
                </p>
              </div>
            ))
          )}
        </Modal>
      )}
    </>
  );
}
function AllocationModal({
  mode,
  id,
  services,
  payments,
  onClose,
  onSaved,
}: {
  mode: "payments" | "refunds";
  id: string;
  services: any[];
  payments: any[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [amounts, setAmounts] = useState<Record<string, string>>({});
  const total = services
    .reduce((n, s) => n + BigInt(amounts[s.id] || 0), 0n)
    .toString();
  return (
    <Modal
      title={
        mode === "payments" ? "Ghi nhận thu tiền" : "Hoàn tiền cho khách hàng"
      }
      onClose={onClose}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setBusy(true);
          const f = new FormData(e.currentTarget),
            d = Object.fromEntries(f);
          try {
            await send("/finance/" + id + "/" + mode, {
              ...d,
              amount: total,
              allocations: services
                .filter((s) => BigInt(amounts[s.id] || 0) > 0n)
                .map((s) => ({ service_id: s.id, amount: amounts[s.id] })),
            });
            onSaved();
            onClose();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="form-grid">
          {mode === "refunds" ? (
            <label>
              Khoản thu gốc
              <select name="payment_id" required>
                <option value="">Chọn khoản thu</option>
                {payments.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} · {vnd(p.amount)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label>
              Phương thức
              <select name="method" required>
                <option value="BANK">Chuyển khoản</option>
                <option value="CASH">Tiền mặt</option>
                <option value="OTHER">Khác</option>
              </select>
            </label>
          )}
          <label>
            {mode === "payments" ? "Ngày thu" : "Ngày hoàn"}
            <input
              type="date"
              name={mode === "payments" ? "paid_at" : "refunded_at"}
              required
              defaultValue={today()}
            />
          </label>
          <label className="full">
            Mã giao dịch / Tham chiếu duy nhất
            <input name="reference" required />
          </label>
          {mode === "refunds" && (
            <label className="full">
              Lý do hoàn tiền
              <textarea name="reason" required />
            </label>
          )}
        </div>
        <h3>Phân bổ theo dịch vụ</h3>
        {services.map((s) => (
          <label key={s.id} className="allocation-row">
            <span>
              {s.name}
              <small>Công nợ {vnd(s.debt)}</small>
            </span>
            <input
              aria-label={"Số tiền phân bổ " + s.name}
              type="number"
              min="0"
              step="1"
              placeholder="0"
              value={amounts[s.id] || ""}
              onChange={(e) =>
                setAmounts((a) => ({ ...a, [s.id]: e.target.value }))
              }
            />
          </label>
        ))}
        <div className="allocation-total">
          <span>Tổng {mode === "payments" ? "thu" : "hoàn"}</span>
          <strong>{vnd(total)}</strong>
        </div>
        {error && <ErrorBox error={error} />}
        <div className="modal-foot">
          <button type="button" className="btn secondary" onClick={onClose}>
            Hủy
          </button>
          <button className="btn" disabled={busy || total === "0"}>
            {busy ? "Đang lưu…" : "Xác nhận ghi nhận"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
