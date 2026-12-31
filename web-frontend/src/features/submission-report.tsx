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
} from "@/components/ui";
import { useData } from "@/hooks/use-data";
import { day, send, today } from "@/lib/api";

type IssueStatus = "OPEN" | "IN_SUPPORT" | "RESOLVED";
type Issue = {
  id: string;
  title: string;
  description: string;
  status: IssueStatus;
  case_code: string;
  case_id: string | null;
  author_name: string;
  created_at: string;
  submission_due_at: string;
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

export function AcceptSubmissionReportButton({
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
            else router.push(`/submission-calendar/reports/${id}`);
          } catch (error) {
            setError((error as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Đang tiếp nhận…" : "Tiếp nhận báo cáo"}
      </button>
      {error && <ErrorBox error={error} />}
    </>
  );
}

export function SubmissionReportPage({ id }: { id: string }) {
  const { user, can } = useAuth();
  const [form, setForm] = useState<
    "recovery" | "reschedule" | null
  >(null);
  const data = useData<IssueDetail>(
    can("task_reports.read") ? "/task-issues/" + id : null,
  );
  if (!can("task_reports.read"))
    return <ErrorBox error="Bạn không có quyền xem báo cáo nộp hồ sơ" />;
  if (data.error) return <ErrorBox error={data.error} />;
  if (data.loading || !data.data) return <Loading />;
  const issue = data.data;
  const canReceive = user.adminLevel === 2 && issue.status === "OPEN";
  const canRespond = user.adminLevel === 2 && issue.status === "IN_SUPPORT";
  const currentDate = today();
  return (
    <>
      <Link
        className="back-link"
        href={user.adminLevel === 0 ? "/work-reports" : "/submission-calendar"}
      >
        {user.adminLevel === 0 ? "Về báo cáo công việc" : "Về lịch nộp"}
      </Link>
      <PageTitle
        title={issue.title}
        description={`${issue.case_code} · Hẹn nộp ${day(issue.submission_due_at)}`}
        action={
          canReceive ? (
            <AcceptSubmissionReportButton id={issue.id} onAccepted={data.reload} />
          ) : canRespond ? (
            <div className="row-actions">
              <button className="btn" onClick={() => setForm("recovery")}>
                Hẹn ngày khắc phục
              </button>
              <button
                className="btn secondary"
                onClick={() => setForm("reschedule")}
              >
                Hẹn ngày nộp mới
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
    </>
  );
}
