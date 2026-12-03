"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/shell";
import { useData, useDebounce } from "@/hooks/use-data";
import { api, apiPath, send, day, params } from "@/lib/api";
import { TaskIssueActions } from "./task-issues";
import {
  Modal,
  FormModal,
  ErrorBox,
  Loading,
  Empty,
  PageTitle,
  SearchInput,
  Pager,
  Badge,
  Table,
} from "@/components/ui";
export function TaskActions({
  task,
  onSaved,
  stayOnPage = false,
}: {
  task: any;
  onSaved: () => void;
  stayOnPage?: boolean;
}) {
  const { user, can } = useAuth();
  const employee = user.adminLevel === 0;
  const router = useRouter();
  const [form, setForm] = useState(false),
    [history, setHistory] = useState(false),
    [declining, setDeclining] = useState(false),
    [accepting, setAccepting] = useState(false),
    [acceptError, setAcceptError] = useState("");
  const own = task.assignee_id === user.id;
  return (
    <div className="row-actions">
      {own && can("tasks.update") && task.status === "WAITING" && (
        <>
          <button
            type="button"
            className="btn secondary small"
            disabled={accepting}
            onClick={async () => {
              setAccepting(true);
              setAcceptError("");
              try {
                await send(`/cases/${task.case_id}/work/claim`, {
                  task_ids: [task.id],
                });
                onSaved();
                if (!stayOnPage && can("task_reports.read"))
                  router.push(`/work-reports?case_id=${task.case_id}`);
              } catch (err) {
                setAcceptError((err as Error).message);
              } finally {
                setAccepting(false);
              }
            }}
          >
            {accepting ? "Đang tiếp nhận…" : "Tiếp nhận"}
          </button>
          {employee && (
            <button
              type="button"
              className="btn secondary small"
              disabled={accepting}
              onClick={() => setDeclining(true)}
            >
              Từ chối
            </button>
          )}
        </>
      )}
      {employee &&
        own &&
        can("tasks.report") &&
        task.status === "PROCESSING" && (
          <button
            type="button"
            className="btn small"
            onClick={() => setForm(true)}
          >
            Hoàn thành
          </button>
        )}
      {!employee && can("task_reports.read") && (
        <button
          className="btn secondary small"
          onClick={() => setHistory(true)}
        >
          Báo cáo ({task.report_count || 0})
        </button>
      )}
      <TaskIssueActions task={task} />
      {acceptError && <ErrorBox error={acceptError} />}
      {declining && (
        <FormModal
          title={`Từ chối đầu việc ${task.title}`}
          onClose={() => setDeclining(false)}
          submitLabel="Xác nhận từ chối"
          fields={[
            { name: "reason", label: "Lý do từ chối", type: "textarea" },
          ]}
          onSubmit={async ({ reason }) => {
            if (!reason.trim()) throw new Error("Nhập lý do từ chối.");
            await send(`/tasks/${task.id}/decline`, { reason: reason.trim() });
            onSaved();
          }}
        />
      )}
      {form && (
        <TaskCompletionForm
          task={task}
          onClose={() => setForm(false)}
          onSaved={onSaved}
        />
      )}
      {history && (
        <ReportHistory task={task} onClose={() => setHistory(false)} />
      )}
    </div>
  );
}
function TaskCompletionForm({
  task,
  onClose,
  onSaved,
}: {
  task: any;
  onClose: () => void;
  onSaved: () => void;
}) {
  const files = useData("/cases/" + task.case_id);
  const uploadedFile = useRef<{ key: string; id: string } | null>(null);
  return (
    <FormModal
      title={`Hoàn thành đầu việc ${task.title}`}
      onClose={onClose}
      fields={[
        {
          name: "content",
          label: "Kết quả và nội dung thực hiện",
          type: "textarea",
          required: false,
        },
        {
          name: "attachment_ids",
          label: "Tài liệu kết quả đã tải lên",
          type: "multiselect",
          required: false,
          options: (files.data?.attachments || [])
            .filter((a: any) => a.task_id === task.id)
            .map((a: any) => ({
              value: a.id,
              label: a.name + " · v" + a.version,
            })),
        },
        {
          name: "file",
          label: "Đính kèm kết quả mới",
          type: "file",
          required: false,
          hint: "PDF, PNG hoặc JPEG, tối đa 10 MB.",
        },
      ]}
      onSubmit={async (d) => {
        const attachment_ids = [...(d.attachment_ids || [])];
        if (d.file instanceof File && d.file.size) {
          const key = JSON.stringify([
            d.file.name,
            d.file.size,
            d.file.lastModified,
          ]);
          if (uploadedFile.current?.key === key)
            attachment_ids.push(uploadedFile.current.id);
          else {
            const body = new FormData();
            body.set("file", d.file);
            body.set("case_id", task.case_id);
            body.set("service_id", task.service_id);
            body.set("task_id", task.id);
            body.set("category", "Kết quả công việc");
            const file = await api("/files", { method: "POST", body });
            attachment_ids.push(file.id);
            uploadedFile.current = { key, id: file.id };
          }
        }
        await send("/tasks/" + task.id + "/reports", {
          progress: 100,
          status: "COMPLETED",
          content: d.content.trim() || "Đã hoàn thành công việc.",
          attachment_ids,
        });
        onSaved();
      }}
      submitLabel="Xác nhận hoàn thành"
    />
  );
}
function ReportCards({ items }: { items: any[] }) {
  return (
    <>
      {items.map((r) => (
        <article className="work-report" key={r.id}>
          <div className="work-report-head">
            <div>
              <strong>{r.task_title}</strong>
              <small>
                {r.author_name} · {day(r.created_at)} ·{" "}
                {new Date(r.created_at).toLocaleTimeString("vi-VN", {
                  timeZone: "Asia/Ho_Chi_Minh",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </small>
            </div>
            <span className="badge badge-processing">{r.progress}%</span>
          </div>
          <div className="work-report-context">
            <Link href={"/cases/" + r.case_id}>{r.case_code}</Link>
            <span>{r.service_name}</span>
            <Badge value={r.task_status} />
          </div>
          <p className="report-content">{r.content}</p>
          {r.blockers && (
            <p className="report-blockers">
              <strong>Vướng mắc / Cần hỗ trợ:</strong> {r.blockers}
            </p>
          )}
          {r.attachments.length > 0 && (
            <div className="row-actions">
              {r.attachments.map((a: any) => (
                <a
                  className="btn secondary small"
                  key={a.id}
                  href={apiPath(`/files/${a.id}/download`)}
                >
                  {a.name}
                </a>
              ))}
            </div>
          )}
        </article>
      ))}
    </>
  );
}
function ReportHistory({ task, onClose }: { task: any; onClose: () => void }) {
  const reports = useData(
    "/task-reports?" + params({ task_id: task.id, limit: 100 }),
  );
  return (
    <Modal title={"Báo cáo: " + task.title} onClose={onClose}>
      {reports.loading ? (
        <Loading />
      ) : reports.error ? (
        <ErrorBox error={reports.error} />
      ) : reports.data?.items.length ? (
        <ReportCards items={reports.data.items} />
      ) : (
        <Empty text="Chưa có báo cáo công việc" />
      )}
    </Modal>
  );
}
export function WorkReportsPage() {
  const { can, user } = useAuth();
  const caseId = useSearchParams().get("case_id") ?? "";
  const [workRevision, setWorkRevision] = useState(0);
  if (!can("task_reports.read"))
    return <ErrorBox error="Bạn không có quyền xem báo cáo công việc" />;
  return (
    <>
      <PageTitle
        title="Báo cáo công việc"
        description="Tiếp nhận công việc được chỉ định, xác nhận hoàn thành hoặc báo cáo sự cố."
        action={
          can("tasks.read") && (
            <a className="btn secondary" href="#designated-work">
              Xem việc được chỉ định
            </a>
          )
        }
      />
      {can("tasks.read") && (
        <WorkToReport key={`${caseId}:${workRevision}`} caseId={caseId} />
      )}
      {user.adminLevel === 0 && can("tasks.report") && (
        <SubmissionReports key={caseId} caseId={caseId} />
      )}
      {can("tasks.read") && (
        <DesignatedWork
          key={caseId}
          caseId={caseId}
          onChanged={() => setWorkRevision((revision) => revision + 1)}
        />
      )}
    </>
  );
}

type DesignatedTask = {
  id: string;
  case_id: string;
  case_code: string;
  payment_code: string | null;
  title: string;
  due_at: string;
  status: "WAITING" | "DECLINED";
  decline_reason: string | null;
  assignee_id: string;
};

function DesignatedWork({
  caseId,
  onChanged,
}: {
  caseId: string;
  onChanged: () => void;
}) {
  const [q, setQ] = useState(""),
    [page, setPage] = useState(1);
  const search = useDebounce(q);
  const data = useData<{ items: DesignatedTask[]; total: number }>(
    "/tasks?" +
      params({ view: "designated", q: search, case_id: caseId, page }),
  );
  return (
    <section id="designated-work" className="panel">
      <div className="panel-head">
        <h2>Công việc được chỉ định</h2>
      </div>
      <div className="filters">
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Tìm đầu việc, mã thanh toán hoặc tên khách hàng…"
        />
      </div>
      {data.error ? (
        <ErrorBox error={data.error} retry={data.reload} />
      ) : data.loading ? (
        <Loading />
      ) : data.data?.items.length ? (
        <>
          <Table
            headers={[
              "Đầu việc",
              "Hạn xử lý",
              "Trạng thái",
              "Thao tác",
              "Mã thanh toán",
            ]}
          >
            {data.data.items.map((task) => (
              <tr key={task.id}>
                <td>
                  <strong>{task.title}</strong>
                </td>
                <td>{day(task.due_at)}</td>
                <td>
                  {task.status === "WAITING" ? (
                    <span className="badge badge-waiting">Chờ tiếp nhận</span>
                  ) : (
                    <Badge value={task.status} />
                  )}
                  {task.decline_reason && (
                    <small className="stage-name">
                      Lý do: {task.decline_reason}
                    </small>
                  )}
                </td>
                <td>
                  {task.status === "WAITING" && (
                    <TaskActions
                      task={task}
                      stayOnPage
                      onSaved={() => {
                        setPage(1);
                        data.reload();
                        onChanged();
                      }}
                    />
                  )}
                </td>
                <td>
                  {task.status === "WAITING" ? (
                    <Link href={`/cases/${task.case_id}`}>
                      {(task.payment_code ?? task.case_code) || "—"}
                    </Link>
                  ) : (
                    (task.payment_code ?? task.case_code) || "—"
                  )}
                </td>
              </tr>
            ))}
          </Table>
          <Pager page={page} total={data.data.total} onChange={setPage} />
        </>
      ) : (
        <Empty text="Chưa có công việc được chỉ định" hint="" />
      )}
    </section>
  );
}

type ReportableSubmission = {
  id: string;
  code: string;
  payment_code: string | null;
  due_at: string;
  customer_name: string | null;
  company_name: string | null;
};

function SubmissionReports({ caseId }: { caseId: string }) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<ReportableSubmission | null>(null);
  const [sentId, setSentId] = useState<string | null>(null);
  const list = useData<{ items: ReportableSubmission[]; total: number }>(
    "/cases/submissions-to-report?" + params({ case_id: caseId, page }),
  );
  if (!list.error && !list.data?.items.length && !sentId && !selected)
    return null;
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Hồ sơ đã qua ngày nộp</h2>
      </div>
      {sentId && (
        <p className="work-report" role="status">
          Đã gửi báo cáo cho Admin cấp 2.{" "}
          <Link href={`/task-issues/${sentId}`}>Xem báo cáo</Link>
        </p>
      )}
      {list.error ? (
        <ErrorBox error={list.error} retry={list.reload} />
      ) : list.loading ? (
        <Loading />
      ) : (
        Boolean(list.data?.items.length) &&
        list.data && (
          <>
            <Table
              headers={[
                "Khách hàng / Công ty",
                "Ngày hẹn nộp",
                "Thao tác",
                "Mã thanh toán",
              ]}
            >
              {list.data.items.map((entry) => (
                <tr key={entry.id}>
                  <td>{entry.customer_name || entry.company_name || "—"}</td>
                  <td>{day(entry.due_at)}</td>
                  <td>
                    <button
                      type="button"
                      className="btn secondary small"
                      onClick={() => setSelected(entry)}
                    >
                      Báo cáo sự cố
                    </button>
                  </td>
                  <td>
                    <Link href={`/cases/${entry.id}`}>
                      {(entry.payment_code ?? entry.code) || "—"}
                    </Link>
                  </td>
                </tr>
              ))}
            </Table>
            <Pager page={page} total={list.data.total} onChange={setPage} />
          </>
        )
      )}
      {selected && (
        <FormModal
          title={`Báo chưa nộp được hồ sơ ${selected.code}`}
          onClose={() => setSelected(null)}
          submitLabel="Gửi Admin cấp 2"
          fields={[
            { name: "reason", label: "Lý do chưa nộp được", type: "textarea" },
          ]}
          onSubmit={async ({ reason }) => {
            if (!reason.trim()) throw new Error("Nhập lý do chưa nộp được.");
            const result = await send(
              `/cases/${selected.id}/submission-result`,
              {
                scheduled_for: selected.due_at,
                outcome: "FAILED",
                reason,
              },
            );
            setSentId(result.issue_id);
            setPage(1);
            list.reload();
          }}
        />
      )}
    </section>
  );
}

function WorkToReport({ caseId }: { caseId: string }) {
  const [page, setPage] = useState(1);
  const tasks = useData(
    "/tasks?" + params({ status: "PROCESSING", case_id: caseId, page }),
  );
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Công việc đang thực hiện</h2>
        {caseId && <Link href="/work-reports">Xem tất cả công việc</Link>}
      </div>
      {tasks.loading ? (
        <Loading />
      ) : tasks.error ? (
        <ErrorBox error={tasks.error} retry={tasks.reload} />
      ) : tasks.data?.items.length ? (
        <>
          <Table
            headers={[
              "Đầu việc",
              "Hạn xử lý",
              "Tiến độ",
              "Thao tác",
              "Mã thanh toán",
            ]}
          >
            {tasks.data.items.map((task: any) => (
              <tr key={task.id}>
                <td>
                  <strong>{task.title}</strong>
                </td>
                <td>{day(task.due_at)}</td>
                <td>{task.progress || 0}%</td>
                <td>
                  <TaskActions
                    task={task}
                    onSaved={() => {
                      tasks.reload();
                      setPage(1);
                    }}
                  />
                </td>
                <td>
                  <Link href={`/cases/${task.case_id}`}>
                    {(task.payment_code ?? task.case_code) || "—"}
                  </Link>
                </td>
              </tr>
            ))}
          </Table>
          <Pager page={page} total={tasks.data.total} onChange={setPage} />
        </>
      ) : (
        <Empty text="Chưa có đầu việc đang thực hiện">
          <Link href="/cases">Xem hồ sơ để nhận việc</Link>
        </Empty>
      )}
    </section>
  );
}
