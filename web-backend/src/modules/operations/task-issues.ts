import { Router, type Request } from "express";
import { z } from "zod";
import { audit } from "../../core/audit.js";
import { branchCode } from "../../core/branches.js";
import { caseAccess, permit, taskAccess } from "../../core/auth.js";
import { assert, date, paging, uuid } from "../../core/http.js";
import {
  one,
  query,
  transaction,
  type DB,
} from "../../infrastructure/database.js";

export const taskIssues = Router();
const status = z.enum(["OPEN", "IN_SUPPORT", "RESOLVED"]);
const issueJoins = `FROM task_issues issue
  LEFT JOIN tasks task ON task.id=issue.task_id
  JOIN cases dossier ON dossier.id=coalesce(issue.case_id,task.case_id)
  JOIN users author ON author.id=issue.author_id
  LEFT JOIN case_submission_results submission ON submission.issue_id=issue.id`;
const issueFields = `issue.id,issue.task_id,issue.author_id,issue.title,issue.description,
  issue.support_needed,issue.status,issue.created_at,issue.updated_at,
  task.title AS task_title,dossier.code AS case_code,
  CASE WHEN $1::boolean OR task.assignee_id=$2 THEN dossier.id END AS case_id,
  author.name AS author_name,submission.scheduled_for AS submission_due_at,submission.rescheduled_for,
  (SELECT response.recovery_due_at FROM task_issue_responses response
   WHERE response.issue_id=issue.id AND response.recovery_due_at IS NOT NULL
   ORDER BY response.created_at DESC,response.id DESC LIMIT 1) AS recovery_due_at`;

taskIssues.get(
  "/task-issues",
  permit("task_reports.read"),
  async (req, res) => {
    const page = paging(req);
    const filter = z
      .object({
        status: status.or(z.literal("")).default(""),
        task_id: uuid.optional(),
        branch: branchCode.optional(),
      })
      .parse(req.query);
    const values = [
      req.auth.adminLevel > 0,
      req.auth.id,
      filter.status,
      filter.task_id ?? null,
      `%${page.q}%`,
      filter.branch ?? null,
    ];
    const where = `WHERE ($1::boolean OR issue.author_id=$2) AND ($3='' OR issue.status=$3)
    AND ($4::uuid IS NULL OR issue.task_id=$4) AND ($6::text IS NULL OR dossier.branch=$6)
    AND (issue.title ILIKE $5 OR task.title ILIKE $5 OR dossier.code ILIKE $5 OR author.name ILIKE $5)`;
    const items = await query(
      `SELECT ${issueFields} ${issueJoins} ${where}
    ORDER BY (issue.status='RESOLVED'),issue.updated_at DESC,issue.id DESC LIMIT $7 OFFSET $8`,
      [...values, page.limit, page.offset],
    );
    const total = await one(
      `SELECT count(*)::int AS total ${issueJoins} ${where}`,
      values,
    );
    res.json({
      items,
      total: total!.total,
      page: page.page,
      limit: page.limit,
    });
  },
);

taskIssues.get(
  "/task-issues/:id",
  permit("task_reports.read"),
  async (req, res) => {
    const id = uuid.parse(req.params.id);
    const issue = await one(
      `SELECT ${issueFields} ${issueJoins} WHERE issue.id=$3 AND ($1::boolean OR issue.author_id=$2)`,
      [req.auth.adminLevel > 0, req.auth.id, id],
    );
    assert(issue, "Không tìm thấy báo cáo trục trặc");
    const responses = await query(
      `SELECT response.*,responder.name AS responder_name FROM task_issue_responses response
    JOIN users responder ON responder.id=response.responder_id WHERE response.issue_id=$1 ORDER BY response.created_at,response.id`,
      [id],
    );
    res.json({ ...issue, responses });
  },
);

taskIssues.post(
  "/tasks/:id/issues",
  permit("tasks.report"),
  async (req, res) => {
    const taskId = uuid.parse(req.params.id);
    const issue = z
      .object({
        title: z.string().trim().min(1).max(160),
        description: z.string().trim().min(1).max(4000),
        support_needed: z.string().trim().max(2000).default(""),
      })
      .parse(req.body);
    const created = await transaction(async (db) => {
      const original = await taskAccess(req, taskId, db);
      const dossier = await caseAccess(req, original.case_id, db, true);
      const task = await taskAccess(req, taskId, db);
      assert(
        req.auth.adminLevel === 0 && task.assignee_id === req.auth.id,
        "Chỉ nhân viên được giao mới báo trục trặc",
        403,
      );
      assert(
        task.status === "PROCESSING",
        "Hãy nhận việc và báo trục trặc khi đang xử lý",
        409,
      );
      assert(
        !["COMPLETED", "CANCELLED", "ARCHIVED"].includes(dossier.status),
        "Hồ sơ đã đóng",
        409,
      );
      return recordTaskIssue(db, req, task, issue);
    });
    res.status(201).json(created);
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
        "SELECT status FROM task_issues WHERE id=$1 FOR UPDATE",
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
      assert(target, "Không tìm thấy trục trặc lịch nộp");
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
          "Trục trặc đã được xử lý",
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
      "Admin cấp 2 phụ trách phản hồi trục trặc",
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
        `SELECT issue.*,coalesce(issue.case_id,task.case_id) AS dossier_id
      FROM task_issues issue LEFT JOIN tasks task ON task.id=issue.task_id
      WHERE issue.id=$1 FOR UPDATE OF issue`,
        [id],
        db,
      );
      assert(issue, "Không tìm thấy báo cáo trục trặc");
      assert(
        issue.task_id || response.recovery_due_at,
        "Hồ sơ cần được hẹn ngày nộp mới",
        404,
      );
      assert(
        issue.status !== "RESOLVED",
        "Báo cáo trục trặc đã được xử lý",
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

export async function recordTaskIssue(
  db: DB,
  req: Request,
  task: { id: string; case_id: string; title: string },
  issue: { title: string; description: string; support_needed: string },
) {
  const row = (await one(
    `INSERT INTO task_issues(task_id,author_id,title,description,support_needed)
  VALUES($1,$2,$3,$4,$5) RETURNING *`,
    [
      task.id,
      req.auth.id,
      issue.title,
      issue.description,
      issue.support_needed,
    ],
    db,
  ))!;
  await notifyCoordinator(
    db,
    task.case_id,
    row.id,
    "Nhân viên báo trục trặc",
    `${task.title} • ${issue.title}`,
  );
  await audit(db, req, "REPORT_TASK_ISSUE", "task_issues", row.id, null, {
    task_id: task.id,
  });
  return row;
}

export async function withdrawTaskIssue(
  db: DB,
  req: Request,
  caseId: string,
  issue: { id: string; status: string; title: string },
) {
  await query(
    "UPDATE task_issues SET status='RESOLVED',updated_at=now() WHERE id=$1",
    [issue.id],
    db,
  );
  await query(
    `INSERT INTO task_issue_responses(issue_id,responder_id,message,status)
     VALUES($1,$2,$3,'RESOLVED')`,
    [issue.id, req.auth.id, "Nhân viên đã rút báo cáo sự cố."],
    db,
  );
  await notifyCoordinator(
    db,
    caseId,
    issue.id,
    "Nhân viên đã rút báo cáo sự cố",
    issue.title,
  );
  await audit(
    db,
    req,
    "WITHDRAW_TASK_ISSUE",
    "task_issues",
    issue.id,
    {
      status: issue.status,
    },
    { status: "RESOLVED" },
  );
}

async function notifyCoordinator(
  db: DB,
  caseId: string,
  issueId: string,
  title: string,
  message: string,
) {
  await query(
    `INSERT INTO notifications(user_id,title,message,case_id,task_issue_id)
     SELECT coordinator.user_id,$1::text,$2::text,$3::uuid,$4::uuid
     FROM admin_accounts coordinator JOIN users u ON u.id=coordinator.user_id
     WHERE coordinator.level=2 AND u.active`,
    [title, message, caseId, issueId],
    db,
  );
}
