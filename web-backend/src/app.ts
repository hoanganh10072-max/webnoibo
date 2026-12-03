import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { randomUUID } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { env } from "./config/env.js";
import { query } from "./infrastructure/database.js";
import { authenticate } from "./core/auth.js";
import { errorHandler, AppError } from "./core/http.js";
import { authRouter } from "./modules/auth/routes.js";
import { crm } from "./modules/crm/routes.js";
import { operations } from "./modules/operations/routes.js";
import { taskReports } from "./modules/operations/task-reports.js";
import { taskIssues } from "./modules/operations/task-issues.js";
import { finance } from "./modules/finance/routes.js";
import { admin } from "./modules/admin/routes.js";
import { reports } from "./modules/reports/routes.js";
export const app = express();
app.disable("x-powered-by");
app.set("trust proxy", env.NODE_ENV === "production" ? 1 : false);
app.use(helmet(), cookieParser(), express.json({ limit: "256kb" }));
app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.setHeader("X-Request-ID", req.requestId);
  res.setHeader("Cache-Control", "no-store");
  if (
    !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
    req.get("Origin") !== env.APP_ORIGIN
  )
    throw new AppError(403, "Origin không hợp lệ");
  next();
});
app.use(
  "/api",
  rateLimit({
    windowMs: 60000,
    limit: 600,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Quá nhiều yêu cầu" },
  }),
);
app.get("/api/health", async (_req, res) => {
  await query("SELECT 1");
  res.json({ status: "ok", service: "kun-global-api" });
});
app.use("/api/auth", authRouter);
app.use(
  "/api",
  authenticate,
  crm,
  operations,
  taskReports,
  taskIssues,
  finance,
  admin,
  reports,
);
app.use((_req, _res, next) =>
  next(new AppError(404, "Không tìm thấy endpoint")),
);
app.use(errorHandler);
