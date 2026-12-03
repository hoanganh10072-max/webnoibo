"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/shell";
import {
  Empty,
  ErrorBox,
  FormModal,
  Loading,
  PageTitle,
  Pager,
  SearchInput,
  Select,
} from "@/components/ui";
import { useData, useDebounce } from "@/hooks/use-data";
import { day, params, send, today } from "@/lib/api";

type IssueStatus = "OPEN" | "IN_SUPPORT" | "RESOLVED";
type Issue = {
  id: string;
  title: string;
  description: string;
  support_needed: string;
  status: IssueStatus;
  task_title: string | null;
  case_code: string;
  case_id: string | null;
  author_name: string;
  created_at: string;
  submission_due_at: string | null;
  rescheduled_for: string | null;
  recovery_due_at: string | null;
};
type IssueDetail = Issue & {
  responses: {
    id: string;
    responder_name: string;
    message: string;
    status: IssueStatus;
    created_at: string;
    recovery_due_at: string | null;
  }[];
};
const statusLabels: Record<IssueStatus, string> = {
  OPEN: "Chờ hỗ trợ",
  IN_SUPPORT: "Đang hỗ trợ",
  RESOLVED: "Đã xử lý",
};
const statusStyles: Record<IssueStatus, string> = {
  OPEN: "badge-high",
  IN_SUPPORT: "badge-processing",
  RESOLVED: "badge-completed",
};

function IssueStatusLabel({ status }: { status: IssueStatus }) {
  return (
    <span className={`badge ${statusStyles[status]}`}>
      {statusLabels[status]}
    </span>
  );
}

export function AcceptTaskIssueButton({
  id,
  onAccepted,
}: {
  id: string;
  onAccepted?: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await send(`/task-issues/${id}/accept`, {});
            if (onAccepted) onAccepted();
            else router.push(`/task-issues/${id}`);
          } catch (error) {
            setError((error as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Đang tiếp nhận…" : "Tiếp nhận sự cố"}
      </button>
      {error && <ErrorBox error={error} />}
    </>
  );
}

export function TaskIssueActions({
  task,
}: {
  task: { id: string; title: string; status: string; assignee_id: string };
}) {
  const { user, can } = useAuth();
  const [formOpen, setFormOpen] = useState(false);
  const [sent, setSent] = useState(false);
  if (user.adminLevel > 0) {
    return can("task_reports.read") ? (
      <Link
        className="btn secondary small"
        href={"/task-issues?" + params({ task_id: task.id })}
      >
        Trục trặc
      </Link>
    ) : null;
  }
  if (
    user.id !== task.assignee_id ||
    task.status !== "PROCESSING" ||
    !can("tasks.report")
  )
    return null;
  return (
    <>
      <button
        type="button"
        className="btn secondary small"
        onClick={() => {
          setSent(false);
          setFormOpen(true);
        }}
      >
        Báo cáo sự cố
      </button>
      {sent && <small role="status">Đã gửi sự cố cho Admin cấp 2.</small>}
      {formOpen && (
        <FormModal
          title="Báo cáo sự cố cho Admin cấp 2"
          onClose={() => setFormOpen(false)}
          submitLabel="Gửi báo cáo sự cố"
          fields={[
            { name: "title", label: "Tiêu đề sự cố" },
            { name: "description", label: "Mô tả sự cố", type: "textarea" },
            {
              name: "support_needed",
              label: "Bạn cần Admin cấp 2 hỗ trợ gì?",
              type: "textarea",
              required: false,
            },
          ]}
          onSubmit={async (data) => {
            await send("/tasks/" + task.id + "/issues", data);
            setSent(true);
          }}
        >
          <p className="issue-form-context">Công việc · {task.title}</p>
        </FormModal>
      )}
    </>
  );
}

export function TaskIssuesPage({ taskId }: { taskId?: string }) {
  const { user, can, branch } = useAuth();
  const coordinator = user.adminLevel === 2;
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const keyword = useDebounce(search);
  const list = useData<{ items: Issue[]; total: number }>(
    can("task_reports.read")
      ? "/task-issues?" +
          params({ task_id: taskId, q: keyword, status, page, branch })
      : null,
  );
  if (!can("task_reports.read"))
    return <ErrorBox error="Bạn không có quyền xem báo cáo trục trặc" />;
  return (
    <>
      <PageTitle
        title={
          coordinator
            ? "Hỗ trợ nhân viên"
            : user.adminLevel === 1
              ? "Báo cáo trục trặc"
              : "Việc sự cố"
        }
        description={
          coordinator
            ? "Tiếp nhận sự cố và hẹn ngày khắc phục cho nhân viên."
            : user.adminLevel === 1
              ? "Theo dõi trục trặc và hướng xử lý của Admin cấp 2."
              : "Theo dõi trục trặc bạn đã báo và phản hồi từ Admin cấp 2."
        }
        action={
          taskId ? (
            <Link className="btn secondary" href="/task-issues">
              Xem tất cả trục trặc
            </Link>
          ) : undefined
        }
      />
      <section className="panel">
        <div className="filters">
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Tìm trục trặc, hồ sơ hoặc nhân viên…"
          />
          <Select
            label="Trạng thái hỗ trợ"
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            options={Object.entries(statusLabels).map(([value, label]) => ({
              value,
              label,
            }))}
          />
        </div>
        {list.error ? (
          <ErrorBox error={list.error} />
        ) : list.loading ? (
          <Loading />
        ) : !list.data?.items.length ? (
          <Empty text="Chưa có báo cáo trục trặc" />
        ) : (
          <>
            {list.data.items.map((issue) => (
              <article className="work-report" key={issue.id}>
                <div className="work-report-head">
                  <strong>
                    <Link href={"/task-issues/" + issue.id}>{issue.title}</Link>
                  </strong>
                  <IssueStatusLabel status={issue.status} />
                </div>
                <div className="work-report-context">
                  {issue.case_code} ·{" "}
                  {issue.submission_due_at
                    ? `Hẹn nộp ${day(issue.submission_due_at)}`
                    : issue.task_title}{" "}
                  · {issue.author_name} · {day(issue.created_at)}
                </div>
                <p className="report-content">{issue.description}</p>
                {issue.recovery_due_at && (
                  <p className="report-blockers">
                    Ngày hẹn khắc phục · {day(issue.recovery_due_at)}
                  </p>
                )}
                {coordinator && issue.status === "OPEN" && (
                  <div className="row-actions">
                    <AcceptTaskIssueButton id={issue.id} />
                  </div>
                )}
              </article>
            ))}
            <Pager page={page} total={list.data.total} onChange={setPage} />
          </>
        )}
      </section>
    </>
  );
}

export function TaskIssuePage({ id }: { id: string }) {
  const { user, can } = useAuth();
  const [form, setForm] = useState<
    "recovery" | "reschedule" | "response" | null
  >(null);
  const data = useData<IssueDetail>(
    can("task_reports.read") ? "/task-issues/" + id : null,
  );
  if (!can("task_reports.read"))
    return <ErrorBox error="Bạn không có quyền xem báo cáo trục trặc" />;
  if (data.error) return <ErrorBox error={data.error} />;
  if (data.loading || !data.data) return <Loading />;
  const issue = data.data;
  const canReceive = user.adminLevel === 2 && issue.status === "OPEN";
  const canRespond = user.adminLevel === 2 && issue.status === "IN_SUPPORT";
  const submissionIssue = Boolean(issue.submission_due_at);
  const currentDate = today();
  return (
    <>
      <Link className="back-link" href="/task-issues">
        Về danh sách trục trặc
      </Link>
      <PageTitle
        title={issue.title}
        description={`${issue.case_code} · ${submissionIssue ? `Hẹn nộp ${day(issue.submission_due_at)}` : issue.task_title}`}
        action={
          canReceive ? (
            <AcceptTaskIssueButton id={issue.id} onAccepted={data.reload} />
          ) : canRespond ? (
            <div className="row-actions">
              <button className="btn" onClick={() => setForm("recovery")}>
                Hẹn ngày khắc phục
              </button>
              <button
                className="btn secondary"
                onClick={() =>
                  setForm(submissionIssue ? "reschedule" : "response")
                }
              >
                {submissionIssue ? "Hẹn ngày nộp mới" : "Phản hồi hỗ trợ"}
              </button>
            </div>
          ) : undefined
        }
      />
      <section className="panel">
        <article className="work-report">
          <div className="work-report-head">
            <div>
              <strong>{issue.author_name}</strong>
              <small>{day(issue.created_at)}</small>
            </div>
            <IssueStatusLabel status={issue.status} />
          </div>
          <p className="report-content">{issue.description}</p>
          {issue.recovery_due_at && (
            <p className="report-blockers">
              <strong>Ngày hẹn khắc phục</strong> · {day(issue.recovery_due_at)}
            </p>
          )}
          {issue.rescheduled_for && (
            <p className="report-blockers">
              <strong>Ngày nộp mới</strong> · {day(issue.rescheduled_for)}
            </p>
          )}
          {issue.support_needed && (
            <p className="report-blockers">
              <strong>Hỗ trợ cần thiết</strong> · {issue.support_needed}
            </p>
          )}
          {issue.case_id && (
            <div className="row-actions">
              <Link href={"/cases/" + issue.case_id}>Xem hồ sơ</Link>
            </div>
          )}
        </article>
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Phản hồi từ Admin cấp 2</h2>
        </div>
        {issue.responses.length === 0 ? (
          <Empty text="Chưa có phản hồi hỗ trợ" />
        ) : (
          issue.responses.map((response) => (
            <article key={response.id} className="work-report">
              <div className="work-report-head">
                <div>
                  <strong>{response.responder_name}</strong>
                  <small>{day(response.created_at)}</small>
                </div>
                <IssueStatusLabel status={response.status} />
              </div>
              {response.recovery_due_at && (
                <p className="report-blockers">
                  Hẹn khắc phục ngày {day(response.recovery_due_at)}
                </p>
              )}
              <p className="report-content">{response.message}</p>
            </article>
          ))
        )}
      </section>
      {form === "recovery" && canRespond && (
        <FormModal
          title="Hẹn ngày khắc phục"
          onClose={() => setForm(null)}
          submitLabel="Gửi lịch hẹn cho nhân viên"
          fields={[
            {
              name: "recovery_due_at",
              label: "Ngày khắc phục",
              type: "date",
              min: currentDate,
              value:
                issue.recovery_due_at && issue.recovery_due_at >= currentDate
                  ? issue.recovery_due_at
                  : currentDate,
            },
            {
              name: "message",
              label: "Hướng xử lý",
              type: "textarea",
              required: false,
            },
          ]}
          onSubmit={async (values) => {
            await send(`/task-issues/${id}/responses`, {
              ...values,
              status: "IN_SUPPORT",
            });
            data.reload();
          }}
        />
      )}
      {form === "reschedule" && canRespond && (
        <FormModal
          title="Hẹn ngày nộp mới"
          onClose={() => setForm(null)}
          submitLabel="Lưu lịch nộp mới"
          fields={[
            {
              name: "due_at",
              label: "Ngày nộp mới",
              type: "date",
              min: currentDate,
            },
            {
              name: "message",
              label: "Hướng xử lý",
              type: "textarea",
              required: false,
            },
          ]}
          onSubmit={async (values) => {
            await send("/task-issues/" + id + "/reschedule", values);
            data.reload();
          }}
        />
      )}
      {form === "response" && canRespond && (
        <FormModal
          title="Phản hồi hỗ trợ"
          onClose={() => setForm(null)}
          submitLabel="Gửi phản hồi"
          fields={[
            {
              name: "message",
              label: "Hướng xử lý / Nội dung phản hồi",
              type: "textarea",
            },
            {
              name: "status",
              label: "Trạng thái hỗ trợ",
              value: "IN_SUPPORT",
              options: [
                { value: "IN_SUPPORT", label: statusLabels.IN_SUPPORT },
                { value: "RESOLVED", label: statusLabels.RESOLVED },
              ],
            },
          ]}
          onSubmit={async (values) => {
            await send("/task-issues/" + id + "/responses", values);
            data.reload();
          }}
        />
      )}
    </>
  );
}
