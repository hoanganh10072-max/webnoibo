import { Router } from "express";
import { z } from "zod";
import { audit } from "../../core/audit.js";
import { caseAccess, permit } from "../../core/auth.js";
import { assert, date, uuid } from "../../core/http.js";
import {
  one,
  query,
  transaction,
} from "../../infrastructure/database.js";

export const taskIssues = Router();
const issueJoins = `FROM task_issues issue
  JOIN case_submission_results submission ON submission.issue_id=issue.id
  JOIN cases dossier ON dossier.id=submission.case_id
  JOIN users author ON author.id=issue.author_id`;
const issueFields = `issue.id,issue.task_id,issue.author_id,issue.title,issue.description,
  issue.support_needed,issue.status,issue.created_at,issue.updated_at,
  dossier.code AS case_code,
  CASE WHEN $1::boolean THEN dossier.id END AS case_id,
  author.name AS author_name,submission.scheduled_for AS submission_due_at,submission.rescheduled_for,
  (SELECT response.recovery_due_at FROM task_issue_responses response
   WHERE response.issue_id=issue.id AND response.recovery_due_at IS NOT NULL
   ORDER BY response.created_at DESC,response.id DESC LIMIT 1) AS recovery_due_at`;

taskIssues.get(
  "/task-issues/:id",
  permit("task_reports.read"),
  async (req, res) => {
    const id = uuid.parse(req.params.id);
    const issue = await one(
      `SELECT ${issueFields} ${issueJoins} WHERE issue.id=$3 AND ($1::boolean OR issue.author_id=$2)`,
      [req.auth.adminLevel > 0, req.auth.id, id],
    );
    assert(issue, "Không tìm thấy báo cáo chưa nộp hồ sơ");
    const responses = await query(
      `SELECT response.*,responder.name AS responder_name FROM task_issue_responses response
    JOIN users responder ON responder.id=response.responder_id WHERE response.issue_id=$1 ORDER BY response.created_at,response.id`,
      [id],
    );
    res.json({ ...issue, responses });
  },
);

taskIssues.post(
  "/task-issues/:id/accept",
  permit("task_reports.read"),
  async (req, res) => {
    assert(
      req.auth.adminLevel === 2,
      "Chỉ Admin cấp 2 được tiếp nhận sự cố",
      403,
    );
    const id = uuid.parse(req.params.id);
    const accepted = await transaction(async (db) => {
      const issue = await one(
        `SELECT issue.status FROM task_issues issue
         JOIN case_submission_results submission ON submission.issue_id=issue.id
         WHERE issue.id=$1 FOR UPDATE OF issue`,
        [id],
        db,
      );
      assert(issue, "Không tìm thấy sự cố");
      assert(issue.status !== "RESOLVED", "Sự cố đã được xử lý", 409);
      if (issue.status === "OPEN") {
        await query(
          "UPDATE task_issues SET status='IN_SUPPORT',updated_at=now() WHERE id=$1",
          [id],
          db,
        );
        await audit(
          db,
          req,
          "ACCEPT_TASK_ISSUE",
          "task_issues",
          id,
          { status: "OPEN" },
          { status: "IN_SUPPORT" },
        );
      }
      return { id, status: "IN_SUPPORT" };
    });
    res.json(accepted);
  },
);

taskIssues.post(
  "/task-issues/:id/reschedule",
  permit("cases.write"),
  permit("task_reports.read"),
  async (req, res) => {
    assert(
      req.auth.adminLevel === 2,
      "Admin cấp 2 phụ trách hẹn lại lịch nộp",
      403,
    );
    const id = uuid.parse(req.params.id);
    const { due_at, message } = z
      .object({
        due_at: date,
        message: z.string().trim().max(3800).default(""),
      })
      .parse(req.body);
    const changed = await transaction(async (db) => {
      const target = await one(
        "SELECT case_id FROM case_submission_results WHERE issue_id=$1",
        [id],
        db,
      );
      assert(target, "Không tìm thấy báo cáo chưa nộp hồ sơ");
      const dossier = await caseAccess(req, target.case_id, db, true);
      const issue = (await one(
        "SELECT * FROM task_issues WHERE id=$1 FOR UPDATE",
        [id],
        db,
      ))!;
      const submission = (await one(
        "SELECT scheduled_for,rescheduled_for FROM case_submission_results WHERE issue_id=$1",
        [id],
        db,
      ))!;
      if (issue.status === "RESOLVED") {
        assert(
          submission.rescheduled_for === due_at,
          "Báo cáo đã được xử lý",
          409,
        );
        return { due_at };
      }
      assert(
        issue.status === "IN_SUPPORT",
        "Hãy tiếp nhận sự cố trước khi hẹn ngày nộp mới",
        409,
      );
      const scheduledFor = dossier.submission_due_at ?? dossier.due_at;
      assert(
        scheduledFor === submission.scheduled_for &&
          !["CANCELLED", "ARCHIVED"].includes(dossier.status),
        "Lịch nộp đã thay đổi hoặc hồ sơ đã đóng",
        409,
      );
      const businessDay = (await one("SELECT CURRENT_DATE AS today", [], db))!
        .today;
      assert(
        due_at >= businessDay && due_at > submission.scheduled_for,
        "Ngày nộp mới phải từ hôm nay và sau ngày hẹn cũ",
        400,
      );
      await query(
        `UPDATE cases SET
         due_at=CASE WHEN submission_due_at IS NULL THEN $2 ELSE due_at END,
         submission_due_at=CASE WHEN submission_due_at IS NOT NULL THEN $2 END,
         updated_at=now() WHERE id=$1`,
        [dossier.id, due_at],
        db,
      );
      await query(
        "UPDATE case_submission_results SET rescheduled_for=$2 WHERE issue_id=$1",
        [id, due_at],
        db,
      );
      await query(
        "UPDATE task_issues SET status='RESOLVED',updated_at=now() WHERE id=$1",
        [id],
        db,
      );
      await query(
        `INSERT INTO task_issue_responses(issue_id,responder_id,message,status)
         VALUES($1,$2,$3,'RESOLVED')`,
        [id, req.auth.id, message || "Đã hẹn ngày nộp mới."],
        db,
      );
      if (issue.author_id !== req.auth.id) {
        await query(
          `INSERT INTO notifications(user_id,title,message,case_id,task_issue_id)
           VALUES($1,'Hồ sơ đã được hẹn ngày nộp mới',$2,$3,$4)`,
          [issue.author_id, dossier.code, dossier.id, id],
          db,
        );
      }
      await audit(
        db,
        req,
        "RESCHEDULE_SUBMISSION",
        "cases",
        dossier.id,
        { scheduled_for: scheduledFor },
        { scheduled_for: due_at, issue_id: id },
      );
      return { due_at };
    });
    res.json(changed);
  },
);

taskIssues.post(
  "/task-issues/:id/responses",
  permit("task_reports.read"),
  async (req, res) => {
    assert(
      req.auth.adminLevel === 2,
      "Admin cấp 2 phụ trách phản hồi báo cáo nộp hồ sơ",
      403,
    );
    const id = uuid.parse(req.params.id);
    const response = z
      .object({
        message: z.string().trim().max(4000).default(""),
        status: z.enum(["IN_SUPPORT", "RESOLVED"]),
        recovery_due_at: date.optional(),
      })
      .parse(req.body);
    assert(
      response.message || response.recovery_due_at,
      "Nhập nội dung phản hồi",
      400,
    );
    assert(
      !response.recovery_due_at || response.status === "IN_SUPPORT",
      "Sự cố có ngày hẹn khắc phục phải ở trạng thái đang hỗ trợ",
      400,
    );
    const created = await transaction(async (db) => {
      const issue = await one(
        `SELECT issue.*,submission.case_id AS dossier_id
         FROM task_issues issue
         JOIN case_submission_results submission ON submission.issue_id=issue.id
         WHERE issue.id=$1 FOR UPDATE OF issue`,
        [id],
        db,
      );
      assert(issue, "Không tìm thấy báo cáo chưa nộp hồ sơ");
      assert(
        response.recovery_due_at,
        "Hồ sơ cần được hẹn ngày nộp mới",
        404,
      );
      assert(
        issue.status !== "RESOLVED",
        "Báo cáo đã được xử lý",
        409,
      );
      const recoveryDate = response.recovery_due_at;
      const message = response.message || "Đã hẹn ngày khắc phục.";
      if (recoveryDate) {
        assert(
          issue.status === "IN_SUPPORT",
          "Hãy tiếp nhận sự cố trước khi hẹn ngày khắc phục",
          409,
        );
        const last = await one(
          `SELECT * FROM task_issue_responses WHERE issue_id=$1 AND recovery_due_at IS NOT NULL
           ORDER BY created_at DESC,id DESC LIMIT 1`,
          [id],
          db,
        );
        if (last?.recovery_due_at === recoveryDate && last.message === message)
          return last;
        const businessDay = (await one("SELECT CURRENT_DATE AS today", [], db))!
          .today;
        assert(
          recoveryDate >= businessDay,
          "Ngày khắc phục phải từ hôm nay trở đi",
          400,
        );
      }
      const row = (await one(
        `INSERT INTO task_issue_responses(issue_id,responder_id,message,status,recovery_due_at,created_at)
      VALUES($1,$2,$3,$4,$5,clock_timestamp()) RETURNING *`,
        [id, req.auth.id, message, response.status, recoveryDate ?? null],
        db,
      ))!;
      await query(
        "UPDATE task_issues SET status=$2,updated_at=now() WHERE id=$1",
        [id, response.status],
        db,
      );
      await query(
        `INSERT INTO notifications(user_id,title,message,case_id,task_issue_id)
      VALUES($1,$2,$3,$4,$5)`,
        [
          issue.author_id,
          recoveryDate
            ? "Admin cấp 2 đã hẹn ngày khắc phục"
            : "Admin cấp 2 đã phản hồi",
          recoveryDate
            ? `${issue.title} · Ngày hẹn ${recoveryDate.split("-").reverse().join("/")}`
            : issue.title,
          issue.dossier_id,
          id,
        ],
        db,
      );
      await audit(
        db,
        req,
        "RESPOND_TASK_ISSUE",
        "task_issues",
        id,
        { status: issue.status },
        {
          status: response.status,
          response_id: row.id,
          recovery_due_at: recoveryDate,
        },
      );
      return row;
    });
    res.status(201).json(created);
  },
);
