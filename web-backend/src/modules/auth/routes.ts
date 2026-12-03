import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import nodemailer from "nodemailer";
import { env } from "../../config/env.js";
import { query, one, transaction } from "../../infrastructure/database.js";
import { assert, text } from "../../core/http.js";
import {
  authenticate,
  passwordCheck,
  passwordHash,
  hashToken,
  token,
} from "../../core/auth.js";
import { audit } from "../../core/audit.js";
export const authRouter = Router();
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Quá nhiều yêu cầu. Thử lại sau 15 phút." },
});
const pw = z.string().min(12).max(128);
const cookie = {
  httpOnly: true,
  secure: env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 8 * 60 * 60 * 1000,
};
authRouter.post("/login", limiter, async (req, res) => {
  const data = z
    .object({
      email: z
        .string()
        .trim()
        .toLowerCase()
        .transform((value) =>
          env.DEMO_MODE === "true" && value === "nhanvien"
            ? "nhanvien@kun.demo"
            : value,
        )
        .pipe(z.email()),
      password: z.string().min(1).max(128),
    })
    .parse(req.body);
  const u = await one("SELECT * FROM users WHERE email=$1", [data.email]);
  // Run scrypt even for unknown users to avoid an inexpensive enumeration path.
  const valid = await passwordCheck(
    data.password,
    u?.password_hash || "00000000000000000000000000000000:" + "00".repeat(64),
  );
  assert(u?.active && valid, "Tài khoản hoặc mật khẩu không đúng", 401);
  const raw = token(),
    csrf = token();
  await transaction(async (db) => {
    await query("DELETE FROM sessions WHERE expires_at<now()", [], db);
    await query(
      "INSERT INTO sessions(token_hash,user_id,csrf_token,version,expires_at) VALUES($1,$2,$3,$4,now()+interval '8 hours')",
      [hashToken(raw), u.id, csrf, u.session_version],
      db,
    );
    req.auth = { ...req.auth, id: u.id };
    await audit(db, req, "LOGIN", "users", u.id, null, { success: true });
  });
  res.cookie("kun_session", raw, cookie).json({ ok: true, csrfToken: csrf });
});
authRouter.get("/me", authenticate, (req, res) =>
  res.json({ user: req.auth, demo: env.DEMO_MODE === "true" }),
);
authRouter.post("/logout", authenticate, async (req, res) => {
  await query("DELETE FROM sessions WHERE token_hash=$1", [
    hashToken(req.cookies.kun_session),
  ]);
  res.clearCookie("kun_session", cookie).json({ ok: true });
});
authRouter.post("/password", authenticate, limiter, async (req, res) => {
  const d = z
    .object({ currentPassword: text, newPassword: pw })
    .parse(req.body);
  const u = await one("SELECT password_hash FROM users WHERE id=$1", [
    req.auth.id,
  ]);
  assert(
    await passwordCheck(d.currentPassword, u!.password_hash),
    "Mật khẩu hiện tại không đúng",
    400,
  );
  const hashed = await passwordHash(d.newPassword);
  await transaction(async (db) => {
    await query(
      "UPDATE users SET password_hash=$1,session_version=session_version+1 WHERE id=$2",
      [hashed, req.auth.id],
      db,
    );
    await query("DELETE FROM sessions WHERE user_id=$1", [req.auth.id], db);
    await audit(db, req, "PASSWORD_CHANGE", "users", req.auth.id, null, {
      changed: true,
    });
  });
  res.clearCookie("kun_session", cookie).json({ ok: true });
});
authRouter.post("/forgot-password", limiter, async (req, res) => {
  assert(
    env.EMAIL_PASSWORD_RESET_DISABLED !== "true",
    "Chưa bật đặt lại mật khẩu qua email. Vui lòng liên hệ quản trị viên.",
    503,
  );
  const { email } = z
    .object({ email: z.email().transform((v) => v.toLowerCase()) })
    .parse(req.body);
  const u = await one("SELECT id,email FROM users WHERE email=$1 AND active", [
    email,
  ]);
  if (u) {
    const raw = token();
    await transaction(async (db) => {
      await query("DELETE FROM password_resets WHERE user_id=$1", [u.id], db);
      await query(
        "INSERT INTO password_resets VALUES($1,$2,now()+interval '30 minutes',NULL)",
        [hashToken(raw), u.id],
        db,
      );
    });
    const url = `${env.APP_ORIGIN}/reset-password?token=${raw}`;
    if (env.SMTP_HOST && env.SMTP_FROM) {
      await nodemailer
        .createTransport({
          host: env.SMTP_HOST,
          port: env.SMTP_PORT,
          secure: env.SMTP_PORT === 465,
          auth: env.SMTP_USER
            ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }
            : undefined,
        })
        .sendMail({
          from: env.SMTP_FROM,
          to: u.email,
          subject: "Đặt lại mật khẩu KUN GLOBAL",
          text: `Liên kết có hiệu lực 30 phút: ${url}`,
        });
    } else if (env.NODE_ENV !== "production") {
      const dir = path.resolve(env.STORAGE_PATH, "outbox");
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, `${u.id}.txt`), `To: ${u.email}\n${url}`, {
        mode: 0o600,
      });
    }
  }
  res.json({
    message: "Nếu email tồn tại, hướng dẫn đặt lại mật khẩu sẽ được gửi.",
  });
});
authRouter.post("/reset-password", limiter, async (req, res) => {
  const d = z
    .object({ token: z.string().regex(/^[a-f0-9]{64}$/), password: pw })
    .parse(req.body);
  const hashed = await passwordHash(d.password);
  await transaction(async (db) => {
    const reset = await one(
      "SELECT * FROM password_resets WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now() FOR UPDATE",
      [hashToken(d.token)],
      db,
    );
    assert(reset, "Liên kết hết hạn hoặc không hợp lệ", 400);
    await query(
      "UPDATE users SET password_hash=$1,session_version=session_version+1 WHERE id=$2",
      [hashed, reset.user_id],
      db,
    );
    await query(
      "UPDATE password_resets SET used_at=now() WHERE token_hash=$1",
      [hashToken(d.token)],
      db,
    );
    await query("DELETE FROM sessions WHERE user_id=$1", [reset.user_id], db);
    req.auth = { ...req.auth, id: reset.user_id };
    await audit(db, req, "PASSWORD_RESET", "users", reset.user_id, null, {
      changed: true,
    });
  });
  res.json({ ok: true });
});
