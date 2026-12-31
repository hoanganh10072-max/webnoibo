"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Users,
  Layers,
  CalendarClock,
  TriangleAlert,
  ContactRound,
  FolderOpen,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Clock3,
  Download,
  MoreHorizontal,
  Trash2,
  Building2,
  UserRound,
  FileCheck2,
  Check,
  X,
} from "lucide-react";
import {
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  ApiError,
  apiPath,
  caseTimeSlots,
  send,
  vnd,
  day,
  labels,
  params,
  today,
  number,
} from "@/lib/api";
import {
  branchLabels,
  branchOptions,
  defaultBranch,
  type Branch,
} from "@/lib/branches";
import { useData, useDebounce } from "@/hooks/use-data";
import { useAuth } from "@/components/shell";
import {
  PageTitle,
  AddButton,
  ErrorBox,
  Loading,
  Empty,
  Table,
  Pager,
  SearchInput,
  Select,
  Badge,
  FormModal,
  Modal,
  type Field,
} from "@/components/ui";
import { SettingsPage } from "./settings";
import { EmployeeAccountsPage } from "./account-management";
import {
  CaseIntake,
  CaseIntakeEdit,
  caseStampOptions,
  compareEmployeeServices,
  type EditableCase,
} from "./case-intake";
import { SubmissionCalendarPage } from "./submission-calendar";
import { TaskActions, WorkReportsPage } from "./task-report";
import { AcceptTaskIssueButton } from "./task-issues";
const opts = (rows: any[] = [], label = "name") =>
  rows.map((r) => ({ value: r.id, label: r[label] }));
const statuses = (values: string[]) =>
  values.map((v) => ({ value: v, label: labels[v] }));
const taskStatuses = statuses([
  "WAITING",
  "PROCESSING",
  "COMPLETED",
  "DECLINED",
]);
const taskDeadlines = [
  { value: "overdue", label: "Quá hạn" },
  { value: "upcoming", label: "Sắp đến hạn" },
];
const customerKinds = ["BUSINESS", "PERSONAL"] as const;
type CustomerKind = (typeof customerKinds)[number];
const customerKindOptions = statuses([...customerKinds]);
type FormConfig = {
  title: string;
  fields: Field[];
  submit: (d: any) => Promise<any>;
};
type CaseServiceProgress = {
  id: string;
  name: string;
  assignee_name: string | null;
  status: "COMPLETED" | "INCOMPLETE" | "ISSUE";
  can_report: boolean;
  can_reopen: boolean;
  can_assign: boolean;
  withdrawable_issue_ids?: string[];
  accepted: boolean;
};
type ServiceUndoOutcome = "REOPEN" | "WITHDRAW_ISSUE";
const caseServiceStatusLabels: Record<CaseServiceProgress["status"], string> = {
  COMPLETED: "Hoàn thành",
  INCOMPLETE: "Chưa hoàn thành",
  ISSUE: "Có sự cố",
};
function caseProgressStatus(status: string, services: CaseServiceProgress[]) {
  return ["PREPARING", "PROCESSING", "WAITING"].includes(status) &&
    services.length > 0 &&
    services.every((service) => service.status === "COMPLETED")
    ? "COMPLETED"
    : status;
}
function CaseServiceStatus({ status }: { status: CaseServiceProgress["status"] }) {
  return (
    <span
      className="case-service-status"
      data-status={status}
      role="img"
      aria-label={caseServiceStatusLabels[status]}
    >
      {status === "COMPLETED" && (
        <Check size={13} strokeWidth={2.5} aria-hidden="true" />
      )}
      {status === "ISSUE" && (
        <X size={13} strokeWidth={2.5} aria-hidden="true" />
      )}
    </span>
  );
}
function CaseServiceCard({
  service,
  busy,
  onComplete,
  onIssue,
  onUndo,
}: {
  service: CaseServiceProgress;
  busy: boolean;
  onComplete: () => void;
  onIssue: () => void;
  onUndo: (outcome: ServiceUndoOutcome) => void;
}) {
  const [open, setOpen] = useState(false);
  const lastPress = useRef<{ at: number; key: string } | null>(null);
  const accepted = service.accepted && service.status !== "COMPLETED";
  const canReport = service.can_report && service.status === "INCOMPLETE";
  const undoOutcome =
    service.can_reopen && service.status === "COMPLETED"
      ? "REOPEN"
      : service.status === "ISSUE" && service.withdrawable_issue_ids?.length
        ? "WITHDRAW_ISSUE"
        : null;
  const undoLabel =
    undoOutcome === "REOPEN" ? "Bỏ dấu hoàn thành" : "Rút báo cáo sự cố";
  const undoKey =
    undoOutcome === "REOPEN"
      ? undoOutcome
      : (service.withdrawable_issue_ids ?? []).join(",");
  const indicator = <CaseServiceStatus status={service.status} />;
  const content = (
    <>
      <span>{service.name}</span>
      {undoOutcome ? (
        <button
          type="button"
          className="case-service-undo"
          disabled={busy}
          aria-label={`${undoLabel} ${service.name}`}
          title={`Nhấp đúp để ${undoLabel.toLowerCase()}`}
          onClick={(event) => {
            const now = performance.now();
            if (
              event.detail === 0 ||
              (lastPress.current?.key === undoKey &&
                now - lastPress.current.at <= 500)
            ) {
              lastPress.current = null;
              onUndo(undoOutcome);
            } else {
              lastPress.current = { at: now, key: undoKey };
            }
          }}
        >
          {indicator}
        </button>
      ) : (
        indicator
      )}
    </>
  );
  return (
    <div className="case-service-item" data-open={open || undefined}>
      {canReport ? (
        <>
          <button
            type="button"
            className="case-service-card"
            data-accepted={accepted || undefined}
            aria-label={`Thao tác dịch vụ ${service.name}`}
            onClick={() => setOpen((current) => !current)}
          >
            {content}
          </button>
          <div className="case-service-actions">
            <button
              type="button"
              className="case-service-outcome"
              data-outcome="COMPLETED"
              title="Hoàn thành"
              aria-label={`Hoàn thành ${service.name}`}
              disabled={busy}
              onClick={onComplete}
            >
              <Check size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="case-service-outcome"
              data-outcome="ISSUE"
              title="Báo sự cố"
              aria-label={`Báo sự cố ${service.name}`}
              disabled={busy}
              onClick={onIssue}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </>
      ) : (
        <div
          className="case-service-card"
          data-accepted={accepted || undefined}
        >
          {content}
        </div>
      )}
    </div>
  );
}
const caseTimeSlotLabel = (slot: keyof typeof caseTimeSlots | null | undefined) =>
  slot ? caseTimeSlots[slot] : "—";
const caseInlineFields = {
  notes: { label: "Ghi chú", path: "notes" },
  time_slot: { label: "Buổi", path: "time-slot" },
};

function CaseFieldEditor({
  id,
  code,
  field,
  value,
}: {
  id: string;
  code: string;
  field: keyof typeof caseInlineFields;
  value: string;
}) {
  const [saved, setSaved] = useState(value);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const changed = draft.trim() !== saved;
  const { label, path } = caseInlineFields[field];
  const isSlot = field === "time_slot";
  const save = async (next: string) => {
    if (saving || next.trim() === saved) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const result = await send(
        `/cases/${id}/${path}`,
        {
          [field]: isSlot && next === "" ? null : next,
          [`previous_${field}`]: isSlot && saved === "" ? null : saved,
        },
        "PATCH",
      );
      setSaved(result[field] ?? "");
      setDraft(result[field] ?? "");
      setMessage("Đã lưu");
    } catch (failure) {
      if (isSlot) setDraft(saved);
      setError((failure as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <form
      className="case-text-editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isSlot) void save(draft);
      }}
    >
      {isSlot ? (
        <select
          aria-label={`${label} hồ sơ ${code}`}
          value={draft}
          disabled={saving}
          onChange={(event) => {
            const next = event.target.value;
            setDraft(next);
            void save(next);
          }}
        >
          <option value="">Chọn buổi</option>
          {Object.entries(caseTimeSlots).map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      ) : (
        <textarea
          aria-label={`${label} hồ sơ ${code}`}
          placeholder="Nhập ghi chú…"
          maxLength={3000}
          value={draft}
          readOnly={saving}
          onChange={(event) => {
            setDraft(event.target.value);
            setError("");
            setMessage("");
          }}
          rows={2}
        />
      )}
      {!isSlot && changed && (
        <button type="submit" className="btn secondary small" disabled={saving}>
          {saving ? "Đang lưu…" : `Lưu ${label.toLowerCase()}`}
        </button>
      )}
      {message && <small role="status">{message}</small>}
      {error && (
        <small className="danger-text" role="alert">
          {error}
        </small>
      )}
    </form>
  );
}
export function WorkspacePage({ section }: { section: string }) {
  const { can, user } = useAuth();
  if (
    section === "dashboard" &&
    user.adminLevel === 0 &&
    !can("cases.read") &&
    can("tasks.read")
  )
    return (
      <PageTitle
        title="Tổng quan"
        description="Theo dõi tiến độ xử lý."
        action={
          <Link
            className="btn secondary"
            href={can("task_reports.read") ? "/work-reports" : "/tasks"}
          >
            Xem việc được giao
          </Link>
        }
      />
    );
  if (section === "dashboard" || section === "cases")
    return <CasesPage dashboard={section === "dashboard"} />;
  if (section === "customers") return <CustomersPage />;
  if (section === "tasks") return <TasksPage />;
  if (section === "work-reports") return <WorkReportsPage />;
  if (section === "employees") return <EmployeeAccountsPage />;
  if (section === "revenue") return <ReportsPage />;
  if (section === "submission-calendar") return <SubmissionCalendarPage />;
  if (section === "settings") return <SettingsPage />;
  if (section === "audit") return <AuditPage />;
  if (section === "notifications") return <NotificationsPage />;
  if (section === "account") return <AccountPage />;
  return (
    <Empty text="Không tìm thấy trang">
      <Link href="/dashboard">Về tổng quan</Link>
    </Empty>
  );
}
export function CasesPage({
  dashboard = false,
  taskDetails = false,
}: {
  dashboard?: boolean;
  taskDetails?: boolean;
}) {
  const { can, user } = useAuth();
  const adminOverview = dashboard && user.adminLevel > 0;
  const employeeOverview = dashboard && user.adminLevel === 0;
  const employeeCaseList = !dashboard && user.adminLevel === 0;
  const browseWork = employeeCaseList && can("tasks.read");
  const coordinatorCases = user.adminLevel === 2 && can("cases.write");
  const managedCases = taskDetails || coordinatorCases;
  const detailedCases = browseWork || (managedCases && !adminOverview);
  const canArchiveCases = user.scope === "ALL" && can("cases.write");
  const adminCaseList = user.adminLevel > 0;
  const employeeIntake = user.adminLevel === 0 && can("cases.intake");
  const [q, setQ] = useState(""),
    [page, setPage] = useState(1),
    [service, setService] = useState(""),
    [showArchived, setShowArchived] = useState(false),
    [assignee, setAssignee] = useState(""),
    [taskStatus, setTaskStatus] = useState(""),
    [taskDeadline, setTaskDeadline] = useState(""),
    [savingResult, setSavingResult] = useState(false),
    [resultFeedback, setResultFeedback] = useState<{
      text: string;
      error: string;
    } | null>(null),
    [reportingIssue, setReportingIssue] = useState<{
      caseId: string;
      service: CaseServiceProgress;
    } | null>(null),
    [assigningService, setAssigningService] = useState<{
      caseId: string;
      service: CaseServiceProgress;
    } | null>(null),
    [intakeOpen, setIntakeOpen] = useState(false),
    [archivingCase, setArchivingCase] = useState<Pick<
      EditableCase,
      "id" | "code"
    > | null>(null),
    [editingIntake, setEditingIntake] = useState<Pick<
      EditableCase,
      "id" | "code"
    > | null>(null);
  const search = useDebounce(q);
  const catalog = useData("/catalog"),
    stats = useData(dashboard ? "/dashboard" : null);
  const limit = dashboard ? 5 : 10;
  const list = useData(
    "/cases?" +
      params({
        service,
        status: showArchived ? "ARCHIVED" : undefined,
        q: search.trim(),
        search_by: taskDetails ? "all" : "customer_company",
        assignee,
        task_status: taskStatus,
        task_deadline: taskDeadline,
        page,
        limit,
        view: detailedCases || adminOverview
          ? "service-results"
          : user.adminLevel === 0
            ? "mine"
            : undefined,
      }),
  );
  const refreshCases = list.refresh;
  const refreshStats = stats.refresh;
  useEffect(() => {
    if (!adminCaseList) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      refreshCases();
      if (dashboard) refreshStats();
    };
    const timer = window.setInterval(refresh, 10000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [adminCaseList, dashboard, refreshCases, refreshStats]);
  const lastPage =
    list.data?.page === page
      ? Math.max(1, Math.ceil(list.data.total / limit))
      : page;
  useEffect(() => {
    if (lastPage < page) setPage(lastPage);
  }, [lastPage, page]);
  const saveServiceOutcome = async (
    caseId: string,
    service: CaseServiceProgress,
    outcome: "COMPLETED" | ServiceUndoOutcome,
  ) => {
    setSavingResult(true);
    setResultFeedback(null);
    try {
      await send(
        `/cases/${caseId}/services/${service.id}/result`,
        outcome === "WITHDRAW_ISSUE"
          ? { outcome, issue_ids: service.withdrawable_issue_ids }
          : { outcome },
      );
      setResultFeedback({
        text:
          outcome === "COMPLETED"
            ? `Đã ghi nhận hoàn thành ${service.name}.`
            : outcome === "REOPEN"
              ? `Đã bỏ dấu hoàn thành ${service.name}.`
              : `Đã rút báo cáo sự cố của bạn về ${service.name}.`,
        error: "",
      });
      list.refresh();
    } catch (error) {
      setResultFeedback({ text: "", error: (error as Error).message });
    } finally {
      setSavingResult(false);
    }
  };
  const k = stats.data?.kpi;
  const intakeAction =
    can("cases.write") || (!dashboard && employeeIntake) ? (
      <AddButton onClick={() => setIntakeOpen(true)}>
        {employeeIntake ? "Tải hồ sơ lên" : "Tiếp nhận hồ sơ"}
      </AddButton>
    ) : undefined;
  const refreshAction = (
    <button
      className="btn secondary"
      disabled={savingResult}
      onClick={() => {
        setResultFeedback(null);
        list.reload();
        stats.reload();
      }}
    >
      Làm mới
    </button>
  );
  return (
    <>
      {dashboard ? (
        <section className="overview-hero" aria-labelledby="overview-heading">
          <div className="overview-hero-content">
            <div className="overview-date">
              <CalendarClock size={16} /> {day(stats.data?.today ?? today())}
            </div>
            <h1 id="overview-heading">
              {user.adminLevel > 0 ? "Tổng quan quản lý" : "Tổng quan"}
            </h1>
            <p>Theo dõi hồ sơ, tiến độ và những việc cần ưu tiên hôm nay.</p>
            {intakeAction}
          </div>
        </section>
      ) : taskDetails ? (
        <PageTitle
          title="Công việc"
          illustrated
          description="Theo dõi hồ sơ và tiến độ công việc của nhân viên."
          action={
            can("tasks.assign") ? (
              <Link className="btn secondary" href="/cases">
                Giao việc từ hồ sơ
              </Link>
            ) : undefined
          }
        />
      ) : (
        <PageTitle
          title={browseWork ? "Hồ sơ" : "Quản lý hồ sơ"}
          description={
            browseWork
              ? "Ghi nhận hoàn thành hoặc báo sự cố trên từng dịch vụ."
              : "Quản lý xuyên suốt từ tiếp nhận đến hoàn tất dịch vụ."
          }
          action={employeeCaseList ? undefined : intakeAction}
          illustrated
        />
      )}
      {dashboard && (
        <>
          {stats.error ? (
            <ErrorBox error={stats.error} retry={stats.reload} />
          ) : (
            <div className="kpi-grid">
              {[
                {
                  label: "Khách hàng",
                  value: k?.customers,
                  icon: Users,
                  color: "gold",
                  caption: "Công ty và khách hàng cá nhân",
                },
                {
                  label: "Tổng hồ sơ",
                  value: k?.cases,
                  icon: FolderOpen,
                  color: "walnut",
                  caption: "Toàn bộ hồ sơ trong phạm vi",
                },
                {
                  label: "Đang xử lý",
                  value: k?.processing,
                  icon: Layers,
                  color: "sand",
                  caption: "Hồ sơ đang hoạt động",
                },
                {
                  label: "Sắp đến hạn",
                  value: k?.upcoming,
                  icon: CalendarClock,
                  color: "amber",
                  caption: "Trong 3 ngày tới",
                },
                {
                  label: "Quá hạn",
                  value: k?.overdue,
                  icon: TriangleAlert,
                  color: "red",
                  caption: "Cần ưu tiên xử lý",
                },
                {
                  label: "Nhân viên",
                  value: k?.employees,
                  icon: ContactRound,
                  color: "copper",
                  caption: "Tài khoản đang hoạt động",
                },
              ]
                .filter((x) => x.value !== null)
                .map((x) => (
                  <div className={`kpi ${x.color}`} key={x.label}>
                    <div className="kpi-top">
                      <span>{x.label}</span>
                      <span className="kpi-icon">
                        <x.icon size={20} />
                      </span>
                    </div>
                    <strong>
                      {x.value === undefined ? "—" : number(x.value)}
                    </strong>
                    <small>{x.caption}</small>
                  </div>
                ))}
            </div>
          )}
        </>
      )}
      {taskDetails && can("employees.read") && (
        <TeamProgressPanel
          onReload={list.reload}
          onSelectEmployee={(id) => {
            setAssignee(id);
            setQ("");
            setService("");
            setTaskStatus("");
            setTaskDeadline("");
            setPage(1);
          }}
        />
      )}
      <section
        className={
          detailedCases
            ? "panel employee-cases"
            : adminOverview
              ? "panel overview-cases"
              : "panel"
        }
        id={taskDetails ? "employee-task-list" : undefined}
      >
        <div className="panel-head">
          <div>
            <h2>
              {taskDetails
                ? "Chi tiết đầu việc"
                : user.adminLevel === 0
                  ? "Hồ sơ tôi tải lên"
                  : "Khách hàng và hồ sơ"}{" "}
              <span className="count-label">{list.data?.total ?? 0}</span>
            </h2>
            {browseWork && employeeIntake && (
              <p>Chỉnh sửa hồ sơ và ghi kết quả dịch vụ ngay trong bảng.</p>
            )}
            {!browseWork && !taskDetails && (
              <p>Tất cả thông tin hồ sơ trong một nơi.</p>
            )}
          </div>
          {!employeeCaseList && (
            <div className="row-actions">{refreshAction}</div>
          )}
        </div>
        <div className="filters">
          <SearchInput
            value={q}
            onChange={(v) => {
              setQ(v);
              setPage(1);
            }}
            placeholder={
              taskDetails
                ? "Tìm đầu việc, khách hàng hoặc mã hồ sơ…"
                : "Tìm theo tên công ty hoặc tên khách hàng…"
            }
          />
          <Select
            label="Dịch vụ"
            value={service}
            onChange={(v) => {
              setService(v);
              setPage(1);
            }}
            options={opts(catalog.data?.services)}
          />
          {adminCaseList && (
            <select
              aria-label="Lưu trữ hồ sơ"
              value={showArchived ? "archived" : "current"}
              onChange={(event) => {
                setShowArchived(event.target.value === "archived");
                setPage(1);
              }}
            >
              <option value="current">Hồ sơ hiện hành</option>
              <option value="archived">Hồ sơ đã lưu trữ</option>
            </select>
          )}
          {taskDetails && (
            <>
              <Select
                label="Nhân viên"
                value={assignee}
                onChange={(value) => {
                  setAssignee(value);
                  setPage(1);
                }}
                options={opts(catalog.data?.employees)}
              />
              <Select
                label="Trạng thái đầu việc"
                value={taskStatus}
                onChange={(value) => {
                  setTaskStatus(value);
                  setPage(1);
                }}
                options={taskStatuses}
              />
              <Select
                label="Hạn xử lý"
                value={taskDeadline}
                onChange={(value) => {
                  setTaskDeadline(value);
                  setPage(1);
                }}
                options={taskDeadlines}
              />
            </>
          )}
          {employeeCaseList && (
            <div
              className="row-actions employee-case-actions"
              role="group"
              aria-label="Thao tác hồ sơ"
            >
              {intakeAction}
              {refreshAction}
            </div>
          )}
        </div>
        {resultFeedback?.error && <ErrorBox error={resultFeedback.error} />}
        {resultFeedback?.text && (
          <p className="case-result-feedback" role="status">
            {resultFeedback.text}
          </p>
        )}
        {list.error ? (
          <ErrorBox error={list.error} retry={list.reload} />
        ) : list.loading ? (
          <Loading />
        ) : !list.data?.items.length ? (
          <Empty
            text={
              browseWork ? "Chưa có hồ sơ bạn tải lên đang xử lý" : undefined
            }
            hint={browseWork ? "" : undefined}
          />
        ) : (
          <>
            {detailedCases ? (
              <Table
                scrollLabel={
                  taskDetails ? "Danh sách hồ sơ" : "Danh sách hồ sơ đang xử lý"
                }
                headers={[
                  "Tên công ty",
                  "Khách hàng",
                  ...(employeeCaseList ? ["Chi nhánh"] : []),
                  "Loại hồ sơ",
                  "Dịch vụ cần làm",
                  "Loại tem",
                  "Số lượng",
                  "Ngày tiếp nhận",
                  "Ngày nộp dự kiến",
                  "Ngày trả dự kiến",
                  "Mức độ ưu tiên",
                  "Ghi chú",
                  "Buổi",
                  "Tổng tiền",
                  "Thao tác",
                ]}
              >
                {list.data.items.map((c: any) => {
                  const services: CaseServiceProgress[] =
                    c.service_progress ?? [];
                  const editable =
                    employeeIntake ||
                    (managedCases &&
                      ["PREPARING", "PROCESSING", "WAITING"].includes(
                        c.status,
                      ));
                  return (
                    <tr
                      key={c.id}
                      className="case-list-row"
                      data-priority={c.priority}
                    >
                      <td className="customer-company-name">
                        {c.company_name || "—"}
                      </td>
                      <td>
                        {managedCases ? (
                          <Link
                            className="customer-link"
                            href={`/cases/${c.id}`}
                          >
                            {c.customer_name || c.company_name || c.code}
                          </Link>
                        ) : (
                          c.customer_name || "—"
                        )}
                        <small className="stage-name">{c.code}</small>
                        {managedCases && (
                          <Badge value={caseProgressStatus(c.status, services)} />
                        )}
                      </td>
                      {employeeCaseList && (
                        <td className="case-nowrap">
                          {c.branch === "HCM"
                            ? "TP.HCM"
                            : (branchLabels[c.branch as Branch] ?? "—")}
                        </td>
                      )}
                      <td>{c.type_name || "—"}</td>
                      <td className="case-table-services">
                        {services.length ? (
                          <ul className="case-service-progress">
                            {services
                              .slice()
                              .sort(compareEmployeeServices)
                              .map((item) => (
                                <li key={item.id}>
                                  <CaseServiceCard
                                    service={item}
                                    busy={savingResult || q !== search}
                                    onComplete={() =>
                                      void saveServiceOutcome(
                                        c.id,
                                        item,
                                        "COMPLETED",
                                      )
                                    }
                                    onUndo={(outcome) =>
                                      void saveServiceOutcome(
                                        c.id,
                                        item,
                                        outcome,
                                      )
                                    }
                                    onIssue={() =>
                                      setReportingIssue({
                                        caseId: c.id,
                                        service: item,
                                      })
                                    }
                                  />
                                  {managedCases && item.assignee_name && (
                                    <small className="stage-name">
                                      {item.assignee_name}
                                    </small>
                                  )}
                                  {managedCases && item.can_assign && (
                                    <button
                                      type="button"
                                      className="btn secondary small"
                                      aria-label={`Giao việc ${item.name}`}
                                      disabled={
                                        !catalog.data?.assignees?.length
                                      }
                                      onClick={() =>
                                        setAssigningService({
                                          caseId: c.id,
                                          service: item,
                                        })
                                      }
                                    >
                                      Giao việc
                                    </button>
                                  )}
                                </li>
                              ))}
                          </ul>
                        ) : (
                          c.services || "—"
                        )}
                      </td>
                      <td>
                        {caseStampOptions.find(
                          ({ value }) => value === c.stamp_type,
                        )?.label ?? "—"}
                      </td>
                      <td>{c.quantity || "—"}</td>
                      <td className="case-nowrap">{day(c.received_at)}</td>
                      <td className="case-nowrap">
                        {day(c.submission_due_at)}
                      </td>
                      <td className="case-nowrap">{day(c.due_at)}</td>
                      <td>{c.priority ? <Badge value={c.priority} /> : "—"}</td>
                      <td className="case-table-notes">
                        {editable ? (
                          <CaseFieldEditor
                            id={c.id}
                            code={c.code}
                            field="notes"
                            value={c.notes ?? ""}
                          />
                        ) : (
                          c.notes || "—"
                        )}
                        {managedCases && c.employee_notes && (
                          <small className="stage-name">
                            Ghi chú nhân viên: {c.employee_notes}
                          </small>
                        )}
                      </td>
                      <td className="case-time-slot">
                        {editable ? (
                          <CaseFieldEditor
                            key={c.time_slot ?? ""}
                            id={c.id}
                            code={c.code}
                            field="time_slot"
                            value={c.time_slot ?? ""}
                          />
                        ) : (
                          caseTimeSlotLabel(c.time_slot)
                        )}
                      </td>
                      <td className="case-nowrap money">{vnd(c.fee)}</td>
                      <td>
                        {employeeIntake && (
                          <div className="case-row-actions">
                            <button
                              type="button"
                              className="btn secondary small"
                              aria-label={`Chỉnh sửa hồ sơ ${c.code}`}
                              onClick={() => setEditingIntake(c)}
                            >
                              Chỉnh sửa
                            </button>
                            <button
                              type="button"
                              className="btn secondary small case-delete"
                              aria-label={`Xóa hồ sơ ${c.code}`}
                              onClick={() => setArchivingCase(c)}
                            >
                              Xóa hồ sơ
                            </button>
                          </div>
                        )}
                        {managedCases && (
                          <div className="case-row-actions">
                            <Link
                              className="btn secondary small"
                              href={`/cases/${c.id}`}
                            >
                              Chi tiết
                            </Link>
                            {canArchiveCases && c.status !== "ARCHIVED" && (
                              <button
                                type="button"
                                className="btn secondary small case-delete"
                                aria-label={`Xóa hồ sơ ${c.code}`}
                                onClick={() => setArchivingCase(c)}
                              >
                                Xóa hồ sơ
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </Table>
            ) : (
              <Table
                scrollLabel={
                  adminOverview ? "Danh sách hồ sơ tổng quan" : undefined
                }
                headers={[
                  "",
                  "Khách hàng / Hồ sơ",
                  ...(adminOverview ? ["Nhân viên tiếp nhận"] : []),
                  "Loại hồ sơ",
                  ...(adminOverview
                    ? ["Dịch vụ cần làm", "Loại tem", "Đơn vị tiếp nhận"]
                    : ["Tiến độ đầu việc"]),
                  "Tiếp nhận",
                  ...(adminOverview ? ["Ngày nộp dự kiến"] : []),
                  "Hẹn trả",
                  ...(employeeOverview ? ["Buổi"] : []),
                  ...(can("finance.read") || can("cases.write")
                    ? ["Phí dịch vụ"]
                    : []),
                  "Trạng thái",
                  "",
                ]}
              >
                {list.data.items.map((c: any) => (
                  <CaseRow
                    key={c.id}
                    row={c}
                    overview={adminOverview}
                    showTimeSlot={employeeOverview}
                    financial={can("finance.read") || can("cases.write")}
                    showAssignmentProgress={user.scope === "ALL"}
                    assignees={
                      can("tasks.assign") ? catalog.data?.assignees : undefined
                    }
                    onAssigned={() => {
                      list.refresh();
                      if (dashboard) stats.reload();
                    }}
                    onArchive={
                      canArchiveCases && c.status !== "ARCHIVED"
                        ? () => setArchivingCase(c)
                        : undefined
                    }
                  />
                ))}
              </Table>
            )}
            <Pager
              page={page}
              total={list.data.total}
              limit={limit}
              onChange={(next) => {
                setPage(next);
              }}
            />
          </>
        )}
      </section>
      {dashboard && (
        <div className="dashboard-bottom">
          <section className="panel deadlines">
            <div className="panel-head">
              <div>
                <h2>
                  <Clock3 size={18} />
                  Hồ sơ cần chú ý
                </h2>
                <p>Ưu tiên các hồ sơ quá hạn và sắp đến hạn.</p>
              </div>
              <Link href="/cases">Xem hồ sơ</Link>
            </div>
            {stats.data?.deadlines.length ? (
              stats.data.deadlines.map((c: any) => (
                <Link
                  className="deadline-row"
                  key={c.id}
                  href={"/cases/" + c.id}
                >
                  <span className="file-icon">
                    <FolderOpen size={20} />
                  </span>
                  <span>
                    <strong>
                      {c.customer_name || c.company_name || c.code}
                    </strong>
                    <small>
                      {(c.customer_name || c.company_name) && `${c.code} · `}
                      {c.owner_name}
                    </small>
                  </span>
                  <span
                    className={
                      c.due_at < today() ? "danger-text" : "amber-text"
                    }
                  >
                    {day(c.due_at)}
                  </span>
                </Link>
              ))
            ) : (
              <Empty text="Không có hồ sơ cần nhắc hạn" />
            )}
          </section>
          <section className="panel completion-panel">
            <div className="panel-head">
              <div>
                <h2>Tiến độ công việc</h2>
                <p>Đầu việc thuộc các hồ sơ trong phạm vi của bạn.</p>
              </div>
              <CheckCircle2 size={21} />
            </div>
            <div className="completion-number">
              {stats.data?.tasks?.done || 0}
              <span>/ {stats.data?.tasks?.total || 0}</span>
            </div>
            <p>đầu việc đã hoàn thành</p>
            {user.adminLevel === 0 && can("task_reports.read") && (
              <p>
                <Link href="/work-reports">
                  {stats.data?.workReports?.today || 0} báo cáo công việc hôm
                  nay
                </Link>
              </p>
            )}
            <div className="progress-track">
              <span
                style={{
                  width: `${stats.data?.tasks.total ? (stats.data.tasks.done / stats.data.tasks.total) * 100 : 0}%`,
                }}
              />
            </div>
            {(user.adminLevel > 0 || can("tasks.read")) && (
              <Link
                className="btn secondary"
                href={
                  user.adminLevel === 0 && can("task_reports.read")
                    ? "/work-reports"
                    : "/tasks"
                }
              >
                {user.adminLevel > 0
                  ? "Quản lý công việc"
                  : "Xem việc được giao"}
              </Link>
            )}
          </section>
        </div>
      )}
      {intakeOpen && (
        <CaseIntake
          catalog={catalog.data ?? undefined}
          userId={user.id}
          requireAssignments={user.adminLevel === 2}
          employeeIntake={employeeIntake}
          onClose={() => setIntakeOpen(false)}
        />
      )}
      {editingIntake && (
        <CaseIntakeEdit
          dossier={editingIntake}
          catalog={catalog.data}
          onSaved={list.reload}
          onClose={() => setEditingIntake(null)}
        />
      )}
      {archivingCase && (
        <FormModal
          title={`Xóa hồ sơ ${archivingCase.code}`}
          fields={[]}
          submitLabel="Xóa hồ sơ"
          onClose={() => setArchivingCase(null)}
          onSubmit={async () => {
            await send(`/cases/${archivingCase.id}/archive`, {});
            if (page > 1 && list.data?.items.length === 1) setPage(page - 1);
            else list.reload();
            if (dashboard) stats.refresh();
          }}
        >
          <p>
            Hồ sơ và các đầu việc sẽ rời danh sách đang xử lý. Quản trị viên có
            thể khôi phục hồ sơ từ lưu trữ.
          </p>
        </FormModal>
      )}
      {reportingIssue && (
        <FormModal
          title={`Báo sự cố · ${reportingIssue.service.name}`}
          fields={[
            { name: "reason", label: "Nội dung sự cố", type: "textarea" },
          ]}
          submitLabel="Gửi Admin cấp 2"
          onClose={() => setReportingIssue(null)}
          onSubmit={async ({ reason }) => {
            await send(
              `/cases/${reportingIssue.caseId}/services/${reportingIssue.service.id}/result`,
              { outcome: "ISSUE", reason: reason.trim() },
            );
            setResultFeedback({
              text: "Đã gửi báo cáo sự cố cho Admin cấp 2.",
              error: "",
            });
            list.refresh();
          }}
        />
      )}
      {assigningService && (
        <FormModal
          title={`Giao việc ${assigningService.service.name}`}
          fields={[
            {
              name: "assignee_id",
              label: "Nhân viên",
              options: opts(catalog.data?.assignees),
            },
          ]}
          submitLabel="Giao việc"
          onClose={() => setAssigningService(null)}
          onSubmit={async ({ assignee_id }) => {
            try {
              await send(
                `/cases/${assigningService.caseId}/services/${assigningService.service.id}/assign`,
                { assignee_id },
              );
            } catch (error) {
              if (error instanceof ApiError && error.status === 409)
                list.refresh();
              throw error;
            }
            list.refresh();
            if (dashboard) stats.refresh();
          }}
        />
      )}
    </>
  );
}
type PreviewService = {
  id: string;
  name: string;
  status: string;
  due_at: string | null;
};

type PreviewTask = {
  id: string;
  service_id: string;
  service_name: string;
  title: string;
  assignee_name: string;
  due_at: string;
  status: string;
  decline_reason: string | null;
};

const caseWorkHeaders = [
  "Dịch vụ",
  "Đầu việc",
  "Người phụ trách",
  "Hạn xử lý",
  "Trạng thái",
];
function CaseRow({
  row: c,
  overview,
  showTimeSlot,
  financial,
  showAssignmentProgress,
  assignees,
  onAssigned,
  onArchive,
}: {
  row: any;
  overview: boolean;
  showTimeSlot: boolean;
  financial: boolean;
  showAssignmentProgress: boolean;
  assignees?: { id: string; name: string }[];
  onAssigned?: () => void;
  onArchive?: () => void;
}) {
  const [openWork, setOpenWork] = useState<{ serviceId?: string } | null>(null);
  const expanded = openWork !== null;
  const [assigning, setAssigning] = useState<PreviewService | null>(null);
  const details = useData<{
    status: string;
    services: PreviewService[];
    tasks: PreviewTask[];
  }>(expanded ? "/cases/" + c.id : null);
  const casePath = `/cases/${c.id}`;
  const customerName = c.customer_name || c.company_name || c.code;
  const tasks = details.data?.tasks ?? [];
  const servicesWithTasks = new Set(tasks.map((task) => task.service_id));
  const servicesWithoutTasks =
    details.data?.services.filter(
      (service) => !servicesWithTasks.has(service.id),
    ) ?? [];
  const selectedService = openWork?.serviceId;
  const shownTasks = selectedService
    ? tasks.filter((task) => task.service_id === selectedService)
    : tasks;
  const shownUnassigned = selectedService
    ? servicesWithoutTasks.filter((service) => service.id === selectedService)
    : servicesWithoutTasks;
  const overviewServices: CaseServiceProgress[] = c.service_progress ?? [];
  const canAssign =
    Boolean(assignees?.length) &&
    ["PREPARING", "PROCESSING", "WAITING"].includes(
      details.data?.status ?? c.status,
    );
  const workTotal = details.data
    ? tasks.length + servicesWithoutTasks.length
    : (c.work_total ?? c.total_tasks);
  const doneTasks = details.data
    ? tasks.filter((task) => task.status === "COMPLETED").length +
      servicesWithoutTasks.filter((service) => service.status === "COMPLETED")
        .length
    : (c.work_done ?? c.done_tasks);
  const waiting = details.data
    ? tasks.filter((task) => task.status === "WAITING").length
    : (c.waiting_tasks ?? 0);
  const declined = details.data
    ? tasks.filter((task) => task.status === "DECLINED").length
    : (c.declined_tasks ?? 0);
  const unassigned = details.data
    ? servicesWithoutTasks.filter((service) => service.status !== "COMPLETED")
        .length
    : (c.unassigned_tasks ?? 0);
  return (
    <>
      <tr
        className={expanded ? "case-list-row expanded-row" : "case-list-row"}
        data-priority={c.priority}
      >
        <td>
          <button
            className="expand-btn"
            aria-label={"Mở đầu việc " + c.code}
            aria-expanded={expanded}
            onClick={() => setOpenWork(expanded ? null : {})}
          >
            {expanded ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
          </button>
        </td>
        <td>
          <Link className="customer-link" href={casePath}>
            {customerName}
          </Link>
          <div className="cell-meta">
            {(c.customer_name || c.company_name) && <span>{c.code}</span>}
            {c.kind && <Badge value={c.kind} />}
            {c.priority && <Badge value={c.priority} />}
          </div>
        </td>
        {overview && <td>{c.received_by_name || "—"}</td>}
        <td>{c.type_name}</td>
        <td className={overview ? "case-table-services" : undefined}>
          {overview ? (
            overviewServices.length ? (
              <ul className="case-service-progress">
                {overviewServices
                  .slice()
                  .sort(compareEmployeeServices)
                  .map((service) => (
                    <li key={service.id}>
                      <button
                        type="button"
                        className="case-service-card"
                        aria-label={`Xem đầu việc ${service.name} · ${caseServiceStatusLabels[service.status]}`}
                        aria-expanded={selectedService === service.id}
                        onClick={() =>
                          setOpenWork(
                            selectedService === service.id
                              ? null
                              : { serviceId: service.id },
                          )
                        }
                      >
                        <span>{service.name}</span>
                        <CaseServiceStatus status={service.status} />
                      </button>
                    </li>
                  ))}
              </ul>
            ) : (
              c.services || "—"
            )
          ) : workTotal > 0 ? (
            <div className="case-task-progress">
              {showAssignmentProgress && (
                <>
                  {unassigned > 0 && (
                    <span className="badge badge-waiting">
                      {unassigned} việc chưa giao
                    </span>
                  )}
                  {waiting > 0 && (
                    <small>{waiting} việc đã giao, chờ nhận</small>
                  )}
                  {declined > 0 && (
                    <span className="badge badge-declined">
                      {declined} việc bị từ chối
                    </span>
                  )}
                  {unassigned === 0 && waiting === 0 && declined === 0 && (
                    <small>Không còn việc chờ nhận</small>
                  )}
                </>
              )}
              <div className="tiny-progress" aria-hidden="true">
                <span style={{ width: `${(doneTasks / workTotal) * 100}%` }} />
              </div>
              <small>
                {doneTasks}/{workTotal} hoàn thành
              </small>
            </div>
          ) : (
            <small>Chưa có đầu việc</small>
          )}
        </td>
        {overview && (
          <>
            <td>
              {caseStampOptions.find(({ value }) => value === c.stamp_type)
                ?.label ?? "—"}
            </td>
            <td>{branchLabels[c.branch as Branch] ?? "—"}</td>
          </>
        )}
        <td>{day(c.received_at)}</td>
        {overview && <td>{day(c.submission_due_at)}</td>}
        <td>
          <span
            className={
              c.due_at < today() &&
              !["COMPLETED", "ARCHIVED", "CANCELLED"].includes(c.status)
                ? "danger-text"
                : ""
            }
          >
            {day(c.due_at)}
          </span>
        </td>
        {showTimeSlot && <td>{caseTimeSlotLabel(c.time_slot)}</td>}
        {financial && <td className="money">{vnd(c.fee)}</td>}
        <td>
          <Badge value={caseProgressStatus(c.status, overviewServices)} />
        </td>
        <td>
          <div className="row-actions">
            <Link
              className="icon-btn"
              href={casePath}
              aria-label={"Chi tiết " + c.code}
            >
              <MoreHorizontal size={19} />
            </Link>
            {onArchive && (
              <button
                type="button"
                className="icon-btn danger-text"
                aria-label={`Xóa hồ sơ ${c.code}`}
                title="Xóa hồ sơ"
                onClick={onArchive}
              >
                <Trash2 size={17} />
              </button>
            )}
          </div>
        </td>
      </tr>
      {expanded && (
        <tr>
          <td
            colSpan={
              (financial ? 9 : 8) + (overview ? 4 : 0) + (showTimeSlot ? 1 : 0)
            }
            className="expanded-content"
          >
            {details.error ? (
              <ErrorBox error={details.error} retry={details.reload} />
            ) : details.loading || !details.data ? (
              <Loading />
            ) : shownTasks.length || shownUnassigned.length ? (
              <Table headers={caseWorkHeaders}>
                {shownUnassigned.map((service) => (
                  <tr key={service.id}>
                    <td>{service.name}</td>
                    <td>{service.name}</td>
                    <td>
                      {canAssign && service.status !== "COMPLETED" ? (
                        <button
                          type="button"
                          className="btn secondary small"
                          aria-label={"Giao việc " + service.name}
                          onClick={() => setAssigning(service)}
                        >
                          Giao việc
                        </button>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>{day(service.due_at ?? c.due_at)}</td>
                    <td>
                      {service.status === "COMPLETED" ? (
                        <Badge value="COMPLETED" />
                      ) : (
                        <span className="badge badge-waiting">
                          Chưa có người nhận
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
                {shownTasks.map((t) => (
                  <tr key={t.id}>
                    <td>{t.service_name}</td>
                    <td>{t.title}</td>
                    <td>{t.assignee_name}</td>
                    <td>{day(t.due_at)}</td>
                    <td>
                      {t.status === "WAITING" ? (
                        <span className="badge badge-waiting">
                          Đã giao · Chờ nhận
                        </span>
                      ) : (
                        <Badge value={t.status} />
                      )}
                      {t.decline_reason && (
                        <small className="stage-name">
                          Lý do: {t.decline_reason}
                        </small>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <Empty text="Hồ sơ chưa có đầu việc" />
            )}
            {assigning && (
              <FormModal
                title={`Giao việc ${assigning.name}`}
                fields={[
                  {
                    name: "assignee_id",
                    label: "Nhân viên",
                    options: opts(assignees),
                  },
                ]}
                submitLabel="Giao việc"
                onSubmit={async ({ assignee_id }) => {
                  try {
                    await send(`${casePath}/services/${assigning.id}/assign`, {
                      assignee_id,
                    });
                  } catch (error) {
                    if (error instanceof ApiError && error.status === 409)
                      details.reload();
                    throw error;
                  }
                  details.reload();
                  onAssigned?.();
                }}
                onClose={() => setAssigning(null)}
              />
            )}
          </td>
        </tr>
      )}
    </>
  );
}

const customerFields = (c: any): Field[] => [
  {
    name: "name",
    label: c.kind === "BUSINESS" ? "Tên công ty" : "Tên khách hàng",
    value: c.name,
  },
  {
    name: "kind",
    label: "Nhóm khách hàng",
    options: customerKindOptions,
    value: c.kind || "PERSONAL",
  },
  {
    name: "company_id",
    label: "Công ty",
    required: false,
    source: "/customers?kind=BUSINESS",
    showWhen: { name: "kind", value: "PERSONAL" },
    selectedOption: c.company_id
      ? { id: c.company_id, name: c.company_name || "Công ty đã chọn" }
      : undefined,
  },
  {
    name: "contact_name",
    label: "Người liên hệ",
    required: false,
    value: c.contact_name,
  },
  { name: "phone", label: "Điện thoại", required: false, value: c.phone },
  {
    name: "email",
    label: "Email",
    type: "email",
    required: false,
    value: c.email,
  },
  { name: "tax_code", label: "Mã số thuế", required: false, value: c.tax_code },
  { name: "address", label: "Địa chỉ", required: false, value: c.address },
  { name: "source", label: "Nguồn khách", required: false, value: c.source },
  {
    name: "notes",
    label: "Ghi chú",
    type: "textarea",
    required: false,
    value: c.notes,
  },
];

const companyCustomerStatuses = [
  { value: "PROCESSING", label: "Đang xử lý" },
  { value: "COMPLETED", label: "Đã hoàn thành" },
] as const;
type CompanyCustomerStatus = (typeof companyCustomerStatuses)[number]["value"];

type CompanyCustomer = {
  id: string;
  name: string;
  code: string;
  phone: string | null;
  email: string | null;
  status: CompanyCustomerStatus;
};

function normalizeCustomerSearch(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("đ", "d");
}

function CompanyCustomers({
  members,
  onSelect,
}: {
  members: CompanyCustomer[];
  onSelect: (member: CompanyCustomer) => void;
}) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<CompanyCustomerStatus>("PROCESSING");
  const query = normalizeCustomerSearch(search.trim());
  const matches = members.filter(
    (member) =>
      member.status === status &&
      (!query ||
        [member.name, member.code, member.phone, member.email].some((value) =>
          normalizeCustomerSearch(value ?? "").includes(query),
        )),
  );

  return (
    <section
      className="company-customers"
      aria-labelledby="company-customers-heading"
    >
      <div className="customer-detail-heading">
        <h3 id="company-customers-heading">Khách hàng thuộc công ty</h3>
        <div
          className="segmented"
          role="group"
          aria-label="Trạng thái xử lý khách hàng"
        >
          {companyCustomerStatuses.map((option) => (
            <button
              type="button"
              key={option.value}
              aria-pressed={status === option.value}
              className={status === option.value ? "active" : ""}
              onClick={() => setStatus(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <SearchInput
        value={search}
        onChange={setSearch}
        placeholder="Tìm theo tên, mã, điện thoại hoặc email…"
      />
      {matches.length ? (
        <Table headers={["Tên khách hàng", "Điện thoại / Email"]}>
          {matches.map((member) => (
            <tr key={member.id}>
              <td>
                <button
                  className="text-btn customer-link"
                  onClick={() => onSelect(member)}
                >
                  {member.name}
                </button>
                <small className="stage-name">{member.code}</small>
              </td>
              <td>
                {member.phone || "—"}
                <small className="stage-name">{member.email}</small>
              </td>
            </tr>
          ))}
        </Table>
      ) : (
        <div role="status">
          {members.length ? (
            <Empty
              text={
                query
                  ? "Không tìm thấy khách hàng phù hợp"
                  : "Chưa có khách hàng ở trạng thái này"
              }
              hint=""
            />
          ) : (
            <Empty
              text="Công ty chưa có khách hàng"
              hint="Khách hàng sẽ xuất hiện sau khi tiếp nhận hồ sơ cho công ty."
            />
          )}
        </div>
      )}
    </section>
  );
}

function CustomersPage() {
  const { can, user } = useAuth();
  const employee = user.adminLevel === 0;
  const canManageCustomers = can("customers.write");
  const canCreateCompany =
    canManageCustomers || can("customers.create_company");
  const companyAction = employee ? "Tạo công ty" : "Thêm công ty";
  const [q, setQ] = useState(""),
    [page, setPage] = useState(1),
    [kind, setKind] = useState<CustomerKind>("BUSINESS"),
    [sort, setSort] = useState("newest"),
    [form, setForm] = useState<FormConfig | null>(null),
    [archivingCompany, setArchivingCompany] = useState<any>(null),
    [selected, setSelected] = useState<any>(null);
  const debounced = useDebounce(q);
  const list = useData(
    can("customers.read")
      ? "/customers?" + params({ q: debounced, page, kind, sort })
      : null,
  );
  const detail = useData(selected ? `/customers/${selected.id}` : null);
  const companyFields = (company: any) =>
    customerFields(company).filter(
      ({ name }) =>
        !["kind", "company_id", "source"].includes(name) &&
        (!employee || name !== "notes"),
    );
  const addCompany = () =>
    setForm({
      title: companyAction,
      fields: [
        ...companyFields({ kind: "BUSINESS" }),
        {
          name: "branch",
          label: "Chi nhánh",
          value: defaultBranch,
          options: branchOptions,
        },
      ],
      submit: async (data) => {
        await send("/customers", {
          ...data,
          kind: "BUSINESS",
        });
        setQ("");
        setPage(1);
        setSort("newest");
      },
    });
  const editCustomer = (customer: any) =>
    setForm({
      title: customer.kind === "BUSINESS" ? "Sửa công ty" : "Sửa khách hàng",
      fields: employee ? companyFields(customer) : customerFields(customer),
      submit: async (data) => {
        await send(
          "/customers/" + customer.id,
          employee ? { ...data, kind: "BUSINESS" } : data,
          "PATCH",
        );
        setSelected((current: any) =>
          current?.id === customer.id
            ? { ...current, name: data.name }
            : current,
        );
      },
    });
  if (!can("customers.read"))
    return <ErrorBox error="Bạn không có quyền xem khách hàng." />;
  return (
    <>
      <PageTitle
        title="Khách hàng"
        description={
          employee
            ? "Tạo và tra cứu thông tin công ty."
            : "Quản lý thông tin công ty và khách hàng."
        }
        action={
          kind === "BUSINESS" && canCreateCompany ? (
            <AddButton onClick={addCompany}>{companyAction}</AddButton>
          ) : undefined
        }
      />
      {!employee && (
        <div className="tabs" role="group" aria-label="Nhóm khách hàng">
          {customerKinds.map((group) => (
            <button
              type="button"
              key={group}
              className={kind === group ? "active" : ""}
              aria-pressed={kind === group}
              onClick={() => {
                setKind(group);
                setPage(1);
              }}
            >
              {labels[group]}
            </button>
          ))}
        </div>
      )}
      <section className="panel">
        <div className="filters">
          <SearchInput
            value={q}
            onChange={(v) => {
              setQ(v);
              setPage(1);
            }}
            placeholder="Tìm theo tên, mã hoặc điện thoại…"
          />
          <Select
            label="Sắp xếp"
            value={sort}
            onChange={setSort}
            options={[
              { value: "newest", label: "Mới nhất" },
              { value: "oldest", label: "Cũ nhất" },
              { value: "name", label: "Tên A–Z" },
            ]}
          />
        </div>
        {list.error ? (
          <ErrorBox error={list.error} />
        ) : list.loading ? (
          <Loading />
        ) : list.data?.items.length ? (
          <>
            <Table
              headers={[
                "Tên",
                "Nhóm",
                ...(kind === "PERSONAL" ? ["Công ty"] : []),
                "Liên hệ",
                "Điện thoại / Email",
                "Hồ sơ",
                "Thao tác",
              ]}
            >
              {list.data.items.map((c: any) => (
                <tr key={c.id}>
                  <td>
                    <button
                      className="text-btn customer-link"
                      onClick={() => setSelected(c)}
                    >
                      {c.name}
                    </button>
                    <small className="stage-name">{c.code}</small>
                  </td>
                  <td>
                    <Badge value={c.kind} />
                  </td>
                  {kind === "PERSONAL" && (
                    <td className="customer-company-name">
                      {c.company_name || "Chưa có công ty"}
                    </td>
                  )}
                  <td>{c.contact_name || "—"}</td>
                  <td>
                    {c.phone || "—"}
                    <small className="stage-name">{c.email}</small>
                  </td>
                  <td>{c.case_count}</td>
                  <td>
                    <div className="row-actions company-row-actions">
                      {(c.kind === "BUSINESS"
                        ? canCreateCompany
                        : canManageCustomers) && (
                        <button
                          className="btn secondary small"
                          aria-label={"Sửa " + c.name}
                          onClick={() => editCustomer(c)}
                        >
                          Sửa
                        </button>
                      )}
                      {c.kind === "BUSINESS" && canCreateCompany && (
                        <button
                          className="btn secondary small danger-text"
                          aria-label={"Xóa " + c.name}
                          onClick={() => setArchivingCompany(c)}
                        >
                          Xóa
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
            <Pager page={page} total={list.data.total} onChange={setPage} />
          </>
        ) : (
          <Empty
            hint={
              debounced
                ? "Thử tìm bằng từ khóa khác."
                : "Dữ liệu được cập nhật khi tiếp nhận hồ sơ."
            }
          />
        )}
      </section>
      {selected && (
        <Modal title={selected.name} onClose={() => setSelected(null)}>
          {detail.error ? (
            <ErrorBox error={detail.error} />
          ) : detail.loading || detail.data?.id !== selected.id ? (
            <Loading />
          ) : (
            <>
              <div className="detail-summary">
                <Badge value={detail.data.kind} />
                <p>
                  {detail.data.phone} · {detail.data.email}
                </p>
                <p>{detail.data.address}</p>
                <p>{detail.data.notes}</p>
                {detail.data.kind === "PERSONAL" && (
                  <p>Công ty: {detail.data.company_name || "Chưa chọn"}</p>
                )}
                {(detail.data.kind === "BUSINESS"
                  ? canCreateCompany
                  : canManageCustomers) && (
                  <button
                    className="btn secondary"
                    onClick={() => editCustomer(detail.data)}
                  >
                    {detail.data.kind === "BUSINESS"
                      ? "Sửa công ty"
                      : "Sửa khách hàng"}
                  </button>
                )}
              </div>
              {detail.data.kind === "BUSINESS" ? (
                <CompanyCustomers
                  key={detail.data.id}
                  members={detail.data.members}
                  onSelect={setSelected}
                />
              ) : (
                <>
                  <h3>Lịch sử hồ sơ</h3>
                  {detail.data.cases.map((c: any) => (
                    <Link
                      className="deadline-row"
                      key={c.id}
                      href={"/cases/" + c.id}
                    >
                      <strong>{c.code}</strong>
                      <Badge value={c.status} />
                      <span>{day(c.due_at)}</span>
                    </Link>
                  ))}
                  {!employee && (
                    <>
                      <h3>Lịch sử chăm sóc</h3>
                      {detail.data.contacts.map((c: any) => (
                        <div className="history-item" key={c.id}>
                          <strong>{c.actor_name}</strong>
                          <p>{c.note}</p>
                          <small>{day(c.created_at)}</small>
                        </div>
                      ))}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </Modal>
      )}
      {form && (
        <FormModal
          title={form.title}
          fields={form.fields}
          onSubmit={async (d) => {
            await form.submit(d);
            list.reload();
            detail.reload();
          }}
          onClose={() => setForm(null)}
        />
      )}
      {archivingCompany && (
        <FormModal
          title="Xóa công ty"
          fields={[]}
          submitLabel="Xóa công ty"
          onClose={() => setArchivingCompany(null)}
          onSubmit={async () => {
            await send(`/customers/${archivingCompany.id}/archive`, {
              reason: "Xóa công ty khỏi danh sách",
            });
            if (selected?.id === archivingCompany.id) setSelected(null);
            if (page > 1 && list.data?.items.length === 1) setPage(page - 1);
            else list.reload();
          }}
        >
          <p>
            Bạn có muốn xóa <strong>{archivingCompany.name}</strong> khỏi danh
            sách?
          </p>
        </FormModal>
      )}
    </>
  );
}
type TeamTaskSummary = {
  today: string;
  employees: {
    id: string;
    name: string;
    accepted_cases: number;
    accepted_tasks: number;
    done_accepted_tasks: number;
    accepted_progress: number | null;
    completed_today: number;
    unfinished_tasks: number;
  }[];
};

type ReceivedCasesResponse = {
  total: number;
  limit: number;
  items: {
    id: string;
    code: string;
    company_name: string | null;
    customer_name: string | null;
    type_name: string | null;
    accepted_progress: number | null;
    accepted_tasks: number;
    done_accepted_tasks: number;
    transferred_tasks: number;
  }[];
};

function AcceptedTaskProgress({
  progress,
  done,
  total,
}: {
  progress: number;
  done: number;
  total: number;
}) {
  return (
    <div className="case-task-progress">
      <strong>{progress}%</strong>
      <div className="tiny-progress" aria-hidden="true">
        <span style={{ width: `${progress}%` }} />
      </div>
      <small>
        {done}/{total} đầu việc hoàn thành
      </small>
    </div>
  );
}

function ReceivedCasesDialog({
  employee,
  onClose,
}: {
  employee: { id: string; name: string; day: string };
  onClose: () => void;
}) {
  const [page, setPage] = useState(1);
  const cases = useData<ReceivedCasesResponse>(
    `/tasks/team-progress/${employee.id}/cases?` +
      params({ day: employee.day, page }),
  );

  return (
    <Modal title={`Hồ sơ đã nhận của ${employee.name}`} onClose={onClose}>
      <p>
        {day(employee.day)}
        {cases.data ? ` · ${number(cases.data.total)} hồ sơ` : ""}
      </p>
      {cases.error ? (
        <ErrorBox error={cases.error} retry={cases.reload} />
      ) : cases.loading ? (
        <Loading />
      ) : cases.data?.items.length ? (
        <>
          <Table headers={["Hồ sơ", "Tiến độ của nhân viên"]}>
            {cases.data.items.map((dossier) => (
              <tr key={dossier.id}>
                <td>
                  <Link className="customer-link" href={`/cases/${dossier.id}`}>
                    {dossier.customer_name ||
                      dossier.company_name ||
                      dossier.code}
                  </Link>
                  <small className="stage-name">
                    {[
                      dossier.customer_name || dossier.company_name
                        ? dossier.code
                        : null,
                      dossier.type_name,
                      dossier.customer_name ? dossier.company_name : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </td>
                <td>
                  {dossier.accepted_progress !== null && (
                    <AcceptedTaskProgress
                      progress={dossier.accepted_progress}
                      done={dossier.done_accepted_tasks}
                      total={dossier.accepted_tasks}
                    />
                  )}
                  {dossier.transferred_tasks > 0 && (
                    <small className="stage-name">
                      {dossier.transferred_tasks} đầu việc đã chuyển giao
                    </small>
                  )}
                </td>
              </tr>
            ))}
          </Table>
          <Pager
            page={page}
            total={cases.data.total}
            limit={cases.data.limit}
            onChange={setPage}
          />
        </>
      ) : (
        <Empty text="Nhân viên chưa nhận hồ sơ trong ngày này" hint="" />
      )}
    </Modal>
  );
}

function TeamProgressPanel({
  onReload,
  onSelectEmployee,
}: {
  onReload: () => void;
  onSelectEmployee: (id: string) => void;
}) {
  const team = useData<TeamTaskSummary>("/tasks/team-progress");
  const teamSummary = team.data;
  const [receivedBy, setReceivedBy] = useState<{
    id: string;
    name: string;
    day: string;
  } | null>(null);
  return (
    <>
      <section className="panel" aria-labelledby="team-progress-title">
        <div className="panel-head">
          <div>
            <h2 id="team-progress-title">Tiến độ nhân viên hôm nay</h2>
            {teamSummary && <p>{day(teamSummary.today)}</p>}
          </div>
          <button
            className="btn secondary"
            onClick={() => {
              team.reload();
              onReload();
            }}
          >
            Làm mới
          </button>
        </div>
        {team.error ? (
          <ErrorBox error={team.error} retry={team.reload} />
        ) : team.loading ? (
          <Loading />
        ) : teamSummary?.employees.length ? (
          <Table
            headers={[
              "Nhân viên",
              "Hồ sơ nhận hôm nay",
              "Đầu việc hoàn thành hôm nay",
              "Đầu việc chưa hoàn thành",
              "Tiến độ việc nhận hôm nay",
            ]}
          >
            {teamSummary.employees.map((employee) => (
              <tr key={employee.id}>
                <td>
                  <a
                    className="customer-link"
                    href="#employee-task-list"
                    onClick={() => onSelectEmployee(employee.id)}
                  >
                    {employee.name}
                  </a>
                </td>
                <td>
                  {employee.accepted_cases > 0 ? (
                    <button
                      type="button"
                      className="btn secondary small"
                      aria-label={`Xem ${employee.accepted_cases} hồ sơ nhận hôm nay của ${employee.name}`}
                      onClick={() =>
                        setReceivedBy({
                          id: employee.id,
                          name: employee.name,
                          day: teamSummary.today,
                        })
                      }
                    >
                      {number(employee.accepted_cases)}
                    </button>
                  ) : (
                    0
                  )}
                </td>
                <td>{number(employee.completed_today)}</td>
                <td>{number(employee.unfinished_tasks)}</td>
                <td>
                  {employee.accepted_progress === null ? (
                    "—"
                  ) : (
                    <AcceptedTaskProgress
                      progress={employee.accepted_progress}
                      done={employee.done_accepted_tasks}
                      total={employee.accepted_tasks}
                    />
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty text="Chưa có nhân viên xử lý" hint="" />
        )}
      </section>
      {receivedBy && (
        <ReceivedCasesDialog
          employee={receivedBy}
          onClose={() => setReceivedBy(null)}
        />
      )}
    </>
  );
}

function TasksPage() {
  const { can, user } = useAuth();
  if (user.adminLevel > 0 && can("cases.read") && can("cases.write"))
    return <CasesPage taskDetails />;
  return <TaskListPage />;
}

function TaskListPage() {
  const { can, user } = useAuth();
  const monitorTeam = user.adminLevel > 0 && can("employees.read");
  const [q, setQ] = useState(""),
    [page, setPage] = useState(1),
    [status, setStatus] = useState(""),
    [assignee, setAssignee] = useState(""),
    [deadline, setDeadline] = useState(""),
    [form, setForm] = useState<FormConfig | null>(null);
  const search = useDebounce(q),
    catalog = useData(can("tasks.assign") ? "/catalog" : null);
  const list = useData(
    "/tasks?" +
      params({
        q: search,
        page,
        status,
        assignee,
        deadline,
        sort: "deadline",
      }),
  );
  return (
    <>
      <PageTitle
        title="Công việc"
        illustrated
        description={
          monitorTeam
            ? "Theo dõi hồ sơ đã nhận và tiến độ làm việc của từng nhân viên."
            : "Theo dõi tiến độ xử lý từng đầu việc."
        }
        action={
          can("tasks.assign") ? (
            <Link className="btn secondary" href="/cases">
              Giao việc từ hồ sơ
            </Link>
          ) : undefined
        }
      />
      {monitorTeam && (
        <TeamProgressPanel
          onReload={list.reload}
          onSelectEmployee={(id) => {
            setAssignee(id);
            setQ("");
            setStatus("");
            setDeadline("");
            setPage(1);
          }}
        />
      )}
      <section
        className="panel"
        id={monitorTeam ? "employee-task-list" : undefined}
      >
        {monitorTeam && (
          <div className="panel-head">
            <h2>Chi tiết đầu việc</h2>
          </div>
        )}
        <div className="filters">
          <SearchInput
            value={q}
            onChange={(v) => {
              setQ(v);
              setPage(1);
            }}
            placeholder="Tìm đầu việc, khách hàng hoặc mã hồ sơ…"
          />
          <Select
            label="Trạng thái"
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            options={taskStatuses}
          />
          {can("tasks.assign") && (
            <Select
              label="Nhân viên"
              value={assignee}
              onChange={(v) => {
                setAssignee(v);
                setPage(1);
              }}
              options={opts(catalog.data?.employees)}
            />
          )}
          <Select
            label="Hạn xử lý"
            value={deadline}
            onChange={(v) => {
              setDeadline(v);
              setPage(1);
            }}
            options={taskDeadlines}
          />
        </div>
        {list.error ? (
          <ErrorBox error={list.error} />
        ) : list.loading ? (
          <Loading />
        ) : list.data?.items.length ? (
          <>
            <Table
              headers={[
                "Đầu việc",
                "Hồ sơ / Dịch vụ",
                "Người phụ trách",
                "Hạn xử lý",
                "Ưu tiên",
                "Trạng thái",
                ...(!monitorTeam ? [""] : []),
              ]}
            >
              {list.data.items.map((t: any) => (
                <tr key={t.id}>
                  <td>
                    <strong>{t.title}</strong>
                    <small className="stage-name">{t.notes}</small>
                  </td>
                  <td>
                    {user.adminLevel > 0 || t.status !== "DECLINED" ? (
                      <Link href={"/cases/" + t.case_id}>{t.case_code}</Link>
                    ) : (
                      t.case_code
                    )}
                    <small className="stage-name">{t.service_name}</small>
                  </td>
                  <td>{t.assignee_name}</td>
                  <td
                    className={
                      t.due_at < today() &&
                      ["WAITING", "PROCESSING"].includes(t.status)
                        ? "danger-text"
                        : ""
                    }
                  >
                    {day(t.due_at)}
                  </td>
                  <td>
                    <Badge value={t.priority} />
                  </td>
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
                  {!monitorTeam && (
                    <td>
                      <TaskActions task={t} onSaved={list.reload} />
                      {can("tasks.assign") &&
                        (can("tasks.assign") || t.assignee_id === user.id) && (
                          <button
                            className="btn secondary small"
                            onClick={() =>
                              setForm({
                                title: "Cập nhật đầu việc",
                                fields: [
                                  ...(user.adminLevel === 1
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
                                          value: t.assignee_id,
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
                            Cập nhật
                          </button>
                        )}
                    </td>
                  )}
                </tr>
              ))}
            </Table>
            {(!monitorTeam || list.data.total > list.data.limit) && (
              <Pager
                page={page}
                total={list.data.total}
                limit={list.data.limit}
                onChange={setPage}
              />
            )}
          </>
        ) : (
          <Empty />
        )}
      </section>
      {form && (
        <FormModal
          title={form.title}
          fields={form.fields}
          onSubmit={async (d) => {
            await form.submit(d);
            list.reload();
          }}
          onClose={() => setForm(null)}
        />
      )}
    </>
  );
}
function ReportsPage() {
  const { can } = useAuth();
  const start = new Date();
  start.setUTCDate(1);
  const [from, setFrom] = useState(start.toISOString().slice(0, 10)),
    [to, setTo] = useState(today()),
    [period, setPeriod] = useState("month"),
    [kind, setKind] = useState(""),
    [service, setService] = useState(""),
    [owner, setOwner] = useState("");
  const catalog = useData("/catalog"),
    url = params({ from, to, kind, service, owner }),
    data = useData(can("reports.read") ? "/reports?" + url : null);
  if (!can("reports.read"))
    return <ErrorBox error="Bạn không có quyền xem báo cáo tài chính." />;
  const t = data.data?.totals;
  const changePeriod = (v: string) => {
    setPeriod(v);
    const d = new Date(today() + "T12:00:00+07:00");
    if (v === "week") d.setDate(d.getDate() - 6);
    else d.setDate(1);
    setFrom(
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(
        d,
      ),
    );
    setTo(today());
  };
  return (
    <>
      <PageTitle
        eyebrow="KUN GLOBAL / TÀI CHÍNH"
        title="Thống kê doanh số"
        description="Theo dõi doanh số, dòng tiền và lợi nhuận theo nhóm hồ sơ."
        action={
          <a className="btn secondary" href={apiPath("/reports/export?" + url)}>
            <Download size={17} />
            Xuất CSV
          </a>
        }
      />
      <div className="report-filters">
        <div className="segmented">
          <button
            className={period === "week" ? "active" : ""}
            onClick={() => changePeriod("week")}
          >
            Theo tuần
          </button>
          <button
            className={period === "month" ? "active" : ""}
            onClick={() => changePeriod("month")}
          >
            Theo tháng
          </button>
        </div>
        <label>
          Từ ngày
          <input
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setPeriod("custom");
            }}
          />
        </label>
        <label>
          Đến ngày
          <input
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setPeriod("custom");
            }}
          />
        </label>
        <Select
          label="Nhóm khách hàng"
          value={kind}
          onChange={setKind}
          options={customerKindOptions}
        />
        <Select
          label="Dịch vụ"
          value={service}
          onChange={setService}
          options={opts(catalog.data?.services)}
        />
        <Select
          label="Nhân viên"
          value={owner}
          onChange={setOwner}
          options={opts(catalog.data?.employees)}
        />
      </div>
      {data.error ? (
        <ErrorBox error={data.error} />
      ) : data.loading ? (
        <Loading />
      ) : (
        <>
          <div className="finance-kpis">
            {[
              {
                label: "Doanh số hồ sơ",
                value: t.receivable,
                icon: FolderOpen,
                color: "sand",
                hint: "Phí dịch vụ sau giảm giá",
              },
              {
                label: "Tiền thực thu ròng",
                value: t.net_collected,
                icon: FileCheck2,
                color: "gold",
                hint: "Tiền thu trừ hoàn trả",
              },
              {
                label: "Còn phải thu",
                value: t.debt,
                icon: Clock3,
                color: "amber",
                hint: "Công nợ còn lại",
              },
            ].map((k) => (
              <div key={k.label} className={`finance-kpi ${k.color}`}>
                <span className="kpi-icon">
                  <k.icon />
                </span>
                <div>
                  <span>{k.label}</span>
                  <strong>{vnd(k.value)}</strong>
                  <small>{k.hint}</small>
                </div>
              </div>
            ))}
          </div>
          <p className="report-definition">{data.data.definition}</p>
          <div className="report-charts">
            <section className="panel chart-panel">
              <div className="panel-head">
                <div>
                  <h2>Doanh số theo ngày tiếp nhận</h2>
                  <p>Phí dịch vụ sau giảm giá · Đơn vị: triệu đồng</p>
                </div>
                <span className="chart-legend">
                  <i />
                  Doanh số
                </span>
              </div>
              <div className="chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.data.trend}
                    margin={{ left: 0, right: 15, top: 10, bottom: 10 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="var(--border)"
                    />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(v) => day(v).slice(0, 5)}
                      tick={{ fontSize: 13 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => (Number(v) / 1000000).toString()}
                      tick={{ fontSize: 13 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(v) => vnd(String(v))}
                      labelFormatter={(v) => day(String(v))}
                    />
                    <Bar
                      dataKey="receivable"
                      isAnimationActive={false}
                      name="Doanh số"
                      fill="var(--chart-gold)"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={42}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
            <section className="panel group-panel">
              <div className="panel-head">
                <div>
                  <h2>Theo nhóm khách hàng</h2>
                  <p>Cơ cấu doanh số phí dịch vụ</p>
                </div>
              </div>
              {[
                "PERSONAL",
                "BUSINESS",
                ...(data.data.byGroup.some((g: any) => g.name === null)
                  ? [null]
                  : []),
              ].map((kind) => {
                const g = data.data.byGroup.find((x: any) => x.name === kind);
                const percent =
                  BigInt(t.receivable) > 0n
                    ? Number(
                        (BigInt(g?.receivable || 0) * 100n) /
                          BigInt(t.receivable),
                      )
                    : 0;
                return (
                  <div className="group-row" key={kind ?? "unlinked"}>
                    <span
                      className={"group-icon " + (kind?.toLowerCase() ?? "")}
                    >
                      {kind === "PERSONAL" ? (
                        <UserRound />
                      ) : kind === "BUSINESS" ? (
                        <Building2 />
                      ) : (
                        <FolderOpen />
                      )}
                    </span>
                    <div>
                      <div>
                        <strong>
                          {kind ? labels[kind] : "Chưa gắn khách hàng"}
                        </strong>
                        <span>{percent}%</span>
                      </div>
                      <b>{vnd(g?.receivable)}</b>
                      <div className="progress-track">
                        <span style={{ width: percent + "%" }} />
                      </div>
                    </div>
                  </div>
                );
              })}
              <div className="group-total">
                <span>Tổng doanh số</span>
                <strong>{vnd(t.receivable)}</strong>
              </div>
            </section>
          </div>
          <div className="metrics-strip">
            {[
              ["Doanh thu ghi nhận", t.revenue],
              ["Giá vốn", t.cost],
              ["Chi phí ngoài giá vốn", t.expense],
              ["Hoa hồng đã duyệt", t.commission],
              ["Lợi nhuận gộp", t.gross_profit],
              ["Lợi nhuận sau chia", t.net_profit],
            ].map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{vnd(value)}</strong>
              </div>
            ))}
          </div>
          <ReportTable title="Theo dịch vụ" rows={data.data.byService} />
          <ReportTable
            title="Theo người phụ trách hồ sơ"
            rows={data.data.byEmployee}
          />
          <section className="panel">
            <div className="panel-head">
              <h2>Chi tiết khách hàng và dịch vụ</h2>
            </div>
            <Table
              headers={[
                "Khách hàng / Hồ sơ",
                "Dịch vụ",
                "Doanh số",
                "Doanh thu",
                "Đã thu ròng",
                "Công nợ",
                "Lợi nhuận sau chia",
              ]}
            >
              {data.data.services.map((s: any) => (
                <tr key={s.id}>
                  <td>
                    {s.customer_name || s.company_name}
                    <small className="stage-name">
                      <Link href={"/cases/" + s.case_id}>{s.case_code}</Link>
                    </small>
                  </td>
                  <td>{s.name}</td>
                  <td>{vnd(s.receivable)}</td>
                  <td>{vnd(s.revenue)}</td>
                  <td>{vnd(s.net_collected)}</td>
                  <td>{vnd(s.debt)}</td>
                  <td>{vnd(s.net_profit)}</td>
                </tr>
              ))}
            </Table>
          </section>
        </>
      )}
    </>
  );
}
function ReportTable({ title, rows }: { title: string; rows: any[] }) {
  return (
    <section className="panel report-table">
      <div className="panel-head">
        <h2>{title}</h2>
      </div>
      <Table
        headers={[
          "Nhóm",
          "Doanh số",
          "Doanh thu",
          "Đã thu ròng",
          "Công nợ",
          "Giá vốn",
          "Hoa hồng",
          "Lợi nhuận sau chia",
        ]}
      >
        {rows.map((r: any) => (
          <tr key={r.name}>
            <td>
              <strong>{r.name}</strong>
            </td>
            {[
              "receivable",
              "revenue",
              "net_collected",
              "debt",
              "cost",
              "commission",
              "net_profit",
            ].map((k) => (
              <td className="money" key={k}>
                {vnd(r[k])}
              </td>
            ))}
          </tr>
        ))}
      </Table>
      {!rows.length && <Empty />}
    </section>
  );
}
function NotificationsPage() {
  const { user, can } = useAuth();
  const list = useData<any[]>("/notifications");
  return (
    <>
      <PageTitle
        title="Thông báo"
        description="Giao việc, hạn xử lý và những thay đổi cần theo dõi."
      />
      <section className="panel">
        {list.error ? (
          <ErrorBox error={list.error} />
        ) : list.loading ? (
          <Loading />
        ) : list.data?.length ? (
          list.data.map((n) => (
            <div
              className={"notification-row " + (!n.read_at ? "unread" : "")}
              key={n.id}
            >
              <span className="file-icon">
                <CalendarClock size={21} />
              </span>
              <div>
                <strong>{n.title}</strong>
                <p>{n.message}</p>
                <small>{day(n.created_at)}</small>
              </div>
              <div className="row-actions">
                {n.task_issue_id &&
                n.task_issue_status === "OPEN" &&
                user.adminLevel === 2 &&
                can("task_reports.read") ? (
                  <AcceptTaskIssueButton id={n.task_issue_id} />
                ) : n.task_issue_id ? (
                  <Link href={"/task-issues/" + n.task_issue_id}>
                    Xem trục trặc
                  </Link>
                ) : (
                  n.case_id && (
                    <Link href={"/cases/" + n.case_id}>Xem hồ sơ</Link>
                  )
                )}
                {!n.read_at && (
                  <button
                    className="btn secondary small"
                    onClick={async () => {
                      await send("/notifications/" + n.id + "/read", {});
                      list.reload();
                    }}
                  >
                    Đánh dấu đã đọc
                  </button>
                )}
              </div>
            </div>
          ))
        ) : (
          <Empty text="Bạn đã xem hết thông báo" />
        )}
      </section>
    </>
  );
}
function AuditPage() {
  const [q, setQ] = useState(""),
    [page, setPage] = useState(1);
  const list = useData("/audit?" + params({ q: useDebounce(q), page }));
  return (
    <>
      <PageTitle
        title="Nhật ký hoạt động"
        description="Lịch sử thao tác được lưu bổ sung và bảo vệ khỏi sửa hoặc xóa."
      />
      <section className="panel">
        <div className="filters">
          <SearchInput
            value={q}
            onChange={(v) => {
              setQ(v);
              setPage(1);
            }}
            placeholder="Tìm hành động, đối tượng hoặc mã…"
          />
        </div>
        {list.error ? (
          <ErrorBox error={list.error} />
        ) : list.loading ? (
          <Loading />
        ) : (
          <>
            <Table
              headers={[
                "Thời điểm",
                "Người thao tác",
                "Hành động",
                "Đối tượng",
                "Chi tiết",
              ]}
            >
              {list.data?.items.map((a: any) => (
                <tr key={a.id}>
                  <td>
                    {day(a.created_at)}
                    <small className="stage-name">
                      {new Date(a.created_at).toLocaleTimeString("vi-VN", {
                        timeZone: "Asia/Ho_Chi_Minh",
                      })}
                    </small>
                  </td>
                  <td>{a.actor_name || "Hệ thống"}</td>
                  <td>
                    <span className="code-tag">{a.action}</span>
                  </td>
                  <td>
                    {a.entity}
                    <small className="stage-name">{a.entity_id}</small>
                  </td>
                  <td>
                    <details>
                      <summary>Xem thay đổi</summary>
                      <pre>
                        {JSON.stringify(
                          { before: a.before_data, after: a.after_data },
                          null,
                          2,
                        )}
                      </pre>
                    </details>
                  </td>
                </tr>
              ))}
            </Table>
            <Pager
              page={page}
              total={list.data?.total || 0}
              onChange={setPage}
            />
          </>
        )}
      </section>
    </>
  );
}
function AccountPage() {
  const { user } = useAuth();
  return (
    <>
      <PageTitle
        title="Tài khoản của tôi"
        description="Thông tin quyền truy cập và bảo mật tài khoản."
      />
      <section className="panel account-panel">
        <h2>{user.name}</h2>
        <p>{user.email}</p>
        <p>
          {user.roles.join(", ")} · {labels[user.scope]}
        </p>
        <h3>Đổi mật khẩu</h3>
        <AccountPassword />
      </section>
    </>
  );
}
function AccountPassword() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}>
        Đổi mật khẩu
      </button>
      {open && (
        <FormModal
          title="Đổi mật khẩu"
          fields={[
            {
              name: "currentPassword",
              label: "Mật khẩu hiện tại",
              type: "password",
            },
            {
              name: "newPassword",
              label: "Mật khẩu mới",
              type: "password",
              hint: "Tối thiểu 12 ký tự. Bạn sẽ đăng xuất khỏi mọi thiết bị.",
            },
          ]}
          onClose={() => setOpen(false)}
          onSubmit={async (d) => {
            await send("/auth/password", d);
            window.location.assign("/login");
          }}
        />
      )}
    </>
  );
}
