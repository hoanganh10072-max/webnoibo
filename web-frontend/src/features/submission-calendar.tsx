"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useAuth } from "@/components/shell";
import {
  Badge,
  Empty,
  ErrorBox,
  Loading,
  Modal,
  PageTitle,
} from "@/components/ui";
import { useData } from "@/hooks/use-data";
import { day, params, send, today } from "@/lib/api";
import { type Branch, branchLabels } from "@/lib/branches";

type SubmissionOutcome = "SUBMITTED" | "FAILED";

type Submission = {
  id: string;
  code: string;
  due_at: string;
  status: string;
  customer_name: string | null;
  company_name: string | null;
  type_name: string | null;
  owner_name: string;
  submission_result: SubmissionOutcome | null;
  submission_issue_id: string | null;
  submission_reason: string | null;
  rescheduled_for: string | null;
};

const weekdays = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "CN"];
const monthStart = (month: string) => new Date(`${month}-01T00:00:00Z`);

export function SubmissionCalendarPage() {
  const { can, branch, user } = useAuth();
  const localToday = today();
  const [month, setMonth] = useState(() => localToday.slice(0, 7));
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const calendar = useData<{
    month: string;
    branch: Branch | null;
    items: Submission[];
  }>(
    can("cases.read")
      ? "/cases/submission-calendar?" + params({ month, branch })
      : null,
  );
  const monthItems =
    calendar.data?.month === month && calendar.data.branch === (branch ?? null)
      ? calendar.data.items
      : undefined;
  const days = new Map<string, Submission[]>();
  for (const submission of monthItems ?? []) {
    const entries = days.get(submission.due_at) ?? [];
    entries.push(submission);
    days.set(submission.due_at, entries);
  }
  const start = monthStart(month);
  const last = monthStart(month);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const dayCount = last.getUTCDate();
  const offset = (start.getUTCDay() + 6) % 7;
  const cellCount = Math.ceil((dayCount + offset) / 7) * 7;
  const selectedSubmissions = selectedDay ? (days.get(selectedDay) ?? []) : [];
  const canRecord = user.adminLevel > 0 && can("cases.write");
  const showIssue = user.adminLevel > 0 && can("task_reports.read");
  const confirmSubmitted = async (entry: Submission) => {
    setSaving(true);
    setSaveError("");
    try {
      await send(`/cases/${entry.id}/submission-result`, {
        scheduled_for: entry.due_at,
        outcome: "SUBMITTED",
      });
      calendar.reload();
    } catch (error) {
      setSaveError((error as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const changeMonth = (direction: number) => {
    const next = monthStart(month);
    next.setUTCMonth(next.getUTCMonth() + direction);
    setMonth(next.toISOString().slice(0, 7));
  };

  if (!can("cases.read"))
    return <ErrorBox error="Bạn không có quyền xem lịch nộp hồ sơ." />;

  return (
    <>
      <PageTitle
        title="Lịch nộp"
        description={
          branch
            ? `Hạn nộp hồ sơ của chi nhánh ${branchLabels[branch]}.`
            : "Hạn nộp hồ sơ theo ngày."
        }
      />
      <section
        className="panel submission-calendar"
        aria-labelledby="submission-month"
      >
        <div className="panel-head submission-calendar-heading">
          <h2 id="submission-month" aria-live="polite">
            Tháng {Number(month.slice(5))}/{month.slice(0, 4)}
          </h2>
          <div
            className="submission-calendar-nav"
            role="group"
            aria-label="Chuyển tháng"
          >
            <button
              type="button"
              className="icon-btn"
              aria-label="Tháng trước"
              disabled={month === "0001-01"}
              onClick={() => changeMonth(-1)}
            >
              <ChevronLeft size={19} />
            </button>
            <button
              type="button"
              className="btn secondary small"
              onClick={() => setMonth(localToday.slice(0, 7))}
            >
              Hôm nay
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Tháng sau"
              disabled={month === "9999-12"}
              onClick={() => changeMonth(1)}
            >
              <ChevronRight size={19} />
            </button>
          </div>
        </div>
        {calendar.error ? (
          <ErrorBox error={calendar.error} retry={calendar.reload} />
        ) : (
          <div
            className="submission-calendar-grid"
            aria-busy={calendar.loading || !monthItems}
          >
            {weekdays.map((name) => (
              <div className="submission-weekday" key={name}>
                {name}
              </div>
            ))}
            {Array.from({ length: cellCount }, (_, index) => {
              const date = index - offset + 1;
              if (date < 1 || date > dayCount)
                return (
                  <div
                    className="submission-outside-day"
                    aria-hidden="true"
                    key={index}
                  />
                );
              const dateKey = `${month}-${String(date).padStart(2, "0")}`;
              const entries = days.get(dateKey) ?? [];
              const submitted = entries.filter(
                (entry) => entry.submission_result === "SUBMITTED",
              ).length;
              const failed = entries.filter(
                (entry) => entry.submission_result === "FAILED",
              ).length;
              const unreported = entries.length - submitted - failed;
              const outcomes =
                dateKey < localToday
                  ? [
                      {
                        count: submitted,
                        text: "đã nộp",
                        style: "badge-completed",
                      },
                      {
                        count: failed,
                        text: "chưa nộp được",
                        style: "badge-high",
                      },
                      {
                        count: unreported,
                      text: "chưa có kết quả",
                        style: "badge-waiting",
                      },
                    ].filter(({ count }) => count > 0)
                  : [];
              const dateLabel = monthItems
                ? [
                    day(dateKey),
                    `${entries.length} hồ sơ`,
                    ...outcomes.map(({ count, text }) => `${count} ${text}`),
                  ].join(", ")
                : day(dateKey);
              return (
                <button
                  type="button"
                  className="submission-day"
                  key={dateKey}
                  aria-haspopup="dialog"
                  aria-current={dateKey === localToday ? "date" : undefined}
                  aria-label={dateLabel}
                  onClick={() => {
                    setSelectedDay(dateKey);
                    calendar.reload();
                  }}
                >
                  <span className="submission-day-number">{date}</span>
                  {monthItems && (
                    <span
                      className={`submission-day-count ${entries.length === 0 ? "no-submissions" : ""}`}
                    >
                      {entries.length} hồ sơ
                    </span>
                  )}
                  {outcomes.map(({ text, count, style }) => (
                    <span
                      className={`badge submission-day-outcome ${style}`}
                      key={text}
                    >
                      {count} {text}
                    </span>
                  ))}
                </button>
              );
            })}
          </div>
        )}
      </section>
      {selectedDay && (
        <Modal
          title={`Hồ sơ nộp ngày ${day(selectedDay)}`}
          onClose={() => {
            setSelectedDay(null);
            setSaveError("");
          }}
        >
          {saveError && <ErrorBox error={saveError} />}
          {calendar.error ? (
            <ErrorBox error={calendar.error} retry={calendar.reload} />
          ) : calendar.loading || !monthItems ? (
            <Loading />
          ) : selectedSubmissions.length ? (
            <ul className="submission-agenda">
              {selectedSubmissions.map((entry) => (
                <li key={entry.id}>
                  <Link href={`/cases/${entry.id}`} className="customer-link">
                    {entry.code}
                  </Link>
                  <dl className="submission-details">
                    <div>
                      <dt>Khách hàng</dt>
                      <dd>{entry.customer_name || "—"}</dd>
                    </div>
                    <div>
                      <dt>Người phụ trách</dt>
                      <dd>{entry.owner_name}</dd>
                    </div>
                    {entry.company_name &&
                      entry.company_name !== entry.customer_name && (
                        <div>
                          <dt>Công ty</dt>
                          <dd>{entry.company_name}</dd>
                        </div>
                      )}
                    {entry.type_name && (
                      <div>
                        <dt>Loại hồ sơ</dt>
                        <dd>{entry.type_name}</dd>
                      </div>
                    )}
                  </dl>
                  <div className="submission-status">
                    {selectedDay >= localToday && (
                      <Badge value={entry.status} />
                    )}
                    {entry.submission_result === "SUBMITTED" && (
                      <span className="badge badge-completed">Đã nộp</span>
                    )}
                    {entry.submission_result === "FAILED" && (
                      <span className="badge badge-high">Chưa nộp được</span>
                    )}
                    {selectedDay < localToday && !entry.submission_result && (
                      <span className="badge badge-high">
                        Quá hạn · Chưa có kết quả nộp
                      </span>
                    )}
                    {entry.rescheduled_for && (
                      <small>Ngày hẹn mới {day(entry.rescheduled_for)}</small>
                    )}
                  </div>
                  {entry.submission_reason && (
                    <p className="report-blockers">
                      <strong>Lý do nhân viên báo</strong>
                      <br />
                      {entry.submission_reason}
                    </p>
                  )}
                  {selectedDay < localToday && !entry.submission_result && (
                    <p className="submission-no-report">
                      Nhân viên chưa báo lý do và chưa có xác nhận hồ sơ đã nộp.
                    </p>
                  )}
                  {showIssue && entry.submission_issue_id && (
                    <div className="submission-actions row-actions">
                      <Link
                        className="btn secondary small"
                        href={`/task-issues/${entry.submission_issue_id}`}
                      >
                        Xem trục trặc
                      </Link>
                    </div>
                  )}
                  {canRecord &&
                    selectedDay < localToday &&
                    !entry.submission_result && (
                      <div className="submission-actions row-actions">
                        <button
                          type="button"
                          className="btn secondary small"
                          disabled={saving}
                          onClick={() => void confirmSubmitted(entry)}
                        >
                          Xác nhận đã nộp
                        </button>
                      </div>
                    )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty text="Không có hồ sơ đến hạn trong ngày này" hint="" />
          )}
        </Modal>
      )}
    </>
  );
}
