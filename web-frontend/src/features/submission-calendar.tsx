"use client";

import { useEffect, useState } from "react";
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
import { caseTimeSlots, day, params, send, today } from "@/lib/api";

type SubmissionOutcome = "SUBMITTED" | "FAILED";
type SubmissionSlot = keyof typeof caseTimeSlots | null;

type Submission = {
  id: string;
  code: string;
  due_at: string;
  time_slot: SubmissionSlot;
  status: string;
  customer_name: string | null;
  company_name: string | null;
  type_name: string | null;
  owner_name: string;
  submission_owner_id: string;
  submission_owner_name: string;
  submission_result: SubmissionOutcome | null;
  submission_issue_id: string | null;
  submission_reason: string | null;
  rescheduled_for: string | null;
};

type AgendaSelection = {
  date: string;
  slot?: SubmissionSlot;
  person?: { id: string; name: string };
};

const weekdays = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "CN"];
const monthStart = (month: string) => new Date(`${month}-01T00:00:00Z`);
const slots = ["AM", "PM"] as const;
const slotLabel = (slot: SubmissionSlot) =>
  slot ? caseTimeSlots[slot] : "Chưa xếp buổi";
function SubmissionDay({
  date,
  slot,
  entries,
  localToday,
  openAgenda,
}: {
  date: string;
  slot: keyof typeof caseTimeSlots;
  entries: Submission[];
  localToday: string;
  openAgenda: (selection: AgendaSelection) => void;
}) {
  const people = new Map<string, string>();
  for (const entry of entries) {
    people.set(entry.submission_owner_id, entry.submission_owner_name);
  }
  const orderedPeople = [...people].sort(([, a], [, b]) =>
    a.localeCompare(b, "vi"),
  );
  const dateLabel = day(date);
  const label = caseTimeSlots[slot];
  return (
    <div className="submission-day">
      <button
        type="button"
        className="submission-day-number"
        aria-haspopup="dialog"
        aria-current={date === localToday ? "date" : undefined}
        aria-label={`${dateLabel}, ${label}`}
        onClick={() => openAgenda({ date, slot })}
      >
        {Number(date.slice(-2))}
      </button>
      {orderedPeople.length > 0 && (
        <ul className="submission-people">
          {orderedPeople.map(([id, name]) => (
            <li key={id}>
              <button
                type="button"
                className="submission-person"
                aria-haspopup="dialog"
                aria-label={`${name}, ${dateLabel}, ${label}`}
                onClick={() => openAgenda({ date, slot, person: { id, name } })}
              >
                {name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SubmissionCalendarPage() {
  const { can, user } = useAuth();
  const canRead = can("cases.read");
  const localToday = today();
  const [month, setMonth] = useState(() => localToday.slice(0, 7));
  const [selected, setSelected] = useState<AgendaSelection | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const calendar = useData<{
    month: string;
    items: Submission[];
    next_scheduled_for: string | null;
  }>(canRead ? "/cases/submission-calendar?" + params({ month }) : null);
  const refreshCalendar = calendar.refresh;
  useEffect(() => {
    if (!canRead) return;
    const refresh = () => {
      if (document.visibilityState === "visible") refreshCalendar();
    };
    const timer = window.setInterval(refresh, 10000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [canRead, refreshCalendar]);
  const monthData = calendar.data?.month === month ? calendar.data : null;
  const monthItems = monthData?.items;
  const nextScheduledFor = monthData?.next_scheduled_for;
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
  const selectedDay = selected?.date;
  const selectedSlot = selected?.slot;
  const selectedPerson = selected?.person;
  const selectedSubmissions = (
    selectedDay ? (days.get(selectedDay) ?? []) : []
  ).filter(
    (entry) =>
      (selectedSlot === undefined ||
        (entry.time_slot ?? null) === selectedSlot) &&
      (!selectedPerson || entry.submission_owner_id === selectedPerson.id),
  );
  const unassignedDays = Array.from(days, ([date, entries]) => ({
    date,
    count: entries.filter((entry) => entry.time_slot == null).length,
  })).filter(({ count }) => count > 0);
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
  const openAgenda = (selection: AgendaSelection) => {
    setSelected(selection);
    calendar.reload();
  };

  if (!canRead)
    return <ErrorBox error="Bạn không có quyền xem lịch nộp hồ sơ." />;

  return (
    <>
      <PageTitle
        title="Lịch nộp"
        description="Theo dõi ngày nộp dự kiến của hồ sơ."
      />
      {calendar.error && (
        <ErrorBox error={calendar.error} retry={calendar.reload} />
      )}
      {!calendar.error && monthItems?.length === 0 && (
        <Empty text="Tháng này không có lịch nộp" hint="">
          {nextScheduledFor && (
            <button
              type="button"
              className="btn secondary small"
              onClick={() => {
                setMonth(nextScheduledFor.slice(0, 7));
                openAgenda({ date: nextScheduledFor });
              }}
            >
              Xem lịch nộp ngày {day(nextScheduledFor)}
            </button>
          )}
        </Empty>
      )}
      {slots.map((slot) => (
        <section
          className="panel submission-calendar"
          data-slot={slot}
          aria-labelledby={`submission-month-${slot}`}
          key={slot}
        >
          <div className="panel-head submission-calendar-heading">
            <div>
              <h2 id={`submission-month-${slot}`}>{caseTimeSlots[slot]}</h2>
              <p aria-live={slot === "AM" ? "polite" : undefined}>
                Tháng {Number(month.slice(5))}/{month.slice(0, 4)}
              </p>
            </div>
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
          {!calendar.error &&
            (monthItems ? (
              <div
                className="submission-calendar-grid"
                aria-busy={calendar.loading}
              >
                {weekdays.map((name) => (
                  <div className="submission-weekday" key={name}>
                    {name}
                  </div>
                ))}
                {Array.from({ length: cellCount }, (_, index) => {
                  const date = index - offset + 1;
                  if (date < 1 || date > dayCount) {
                    return (
                      <div
                        className="submission-outside-day"
                        aria-hidden="true"
                        key={index}
                      />
                    );
                  }
                  const dateKey = `${month}-${String(date).padStart(2, "0")}`;
                  return (
                    <SubmissionDay
                      key={dateKey}
                      date={dateKey}
                      slot={slot}
                      entries={(days.get(dateKey) ?? []).filter(
                        (entry) => entry.time_slot === slot,
                      )}
                      localToday={localToday}
                      openAgenda={openAgenda}
                    />
                  );
                })}
              </div>
            ) : (
              <Loading />
            ))}
        </section>
      ))}
      {unassignedDays.length > 0 && !calendar.error && (
        <section className="panel" aria-labelledby="submission-unassigned">
          <div className="panel-head">
            <h2 id="submission-unassigned">Chưa xếp buổi</h2>
          </div>
          <ul className="submission-unassigned-days">
            {unassignedDays.map(({ date, count }) => (
              <li key={date}>
                <button
                  type="button"
                  className="btn secondary small"
                  onClick={() => openAgenda({ date, slot: null })}
                >
                  {day(date)} · {count} hồ sơ
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {selectedDay && (
        <Modal
          title={[
            selectedPerson?.name,
            selectedSlot === undefined ? null : slotLabel(selectedSlot),
            `Hồ sơ nộp ngày ${day(selectedDay)}`,
          ]
            .filter(Boolean)
            .join(" · ")}
          onClose={() => {
            setSelected(null);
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
                    {selectedSlot === undefined && (
                      <div>
                        <dt>Buổi</dt>
                        <dd>{slotLabel(entry.time_slot ?? null)}</dd>
                      </div>
                    )}
                    <div>
                      <dt>Khách hàng</dt>
                      <dd>{entry.customer_name || "—"}</dd>
                    </div>
                    <div>
                      <dt>Người đi nộp</dt>
                      <dd>{entry.submission_owner_name}</dd>
                    </div>
                    {entry.owner_name !== entry.submission_owner_name && (
                      <div>
                        <dt>Người phụ trách</dt>
                        <dd>{entry.owner_name}</dd>
                      </div>
                    )}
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
                        href={`/submission-calendar/reports/${entry.submission_issue_id}`}
                      >
                        Xem báo cáo chưa nộp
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
            <Empty
              text={
                selectedPerson
                  ? "Nhân viên này không có hồ sơ trong buổi đã chọn"
                  : selectedSlot === undefined
                    ? "Không có hồ sơ đến hạn trong ngày này"
                    : "Không có hồ sơ trong khung này"
              }
              hint=""
            />
          )}
        </Modal>
      )}
    </>
  );
}
