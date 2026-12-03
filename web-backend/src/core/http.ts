import type { Request, Response, NextFunction } from "express";
import { ZodError, z } from "zod";
export class AppError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function assert(
  value: unknown,
  message = "Không tìm thấy dữ liệu",
  status = 404,
): asserts value {
  if (!value) throw new AppError(status, message);
}
export const uuid = z.string().uuid();
export const text = z.string().trim().min(1).max(1000);
export const money = z
  .union([
    z.string().regex(/^\d{1,14}$/),
    z.number().int().nonnegative().max(99999999999999),
  ])
  .transform(String);
export const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(v);
    return Number.isFinite(+d) && d.toISOString().slice(0, 10) === v;
  }, "Ngày không hợp lệ");
export const status = z.enum(["WAITING", "PROCESSING", "COMPLETED"]);
export const priority = z.enum(["LOW", "NORMAL", "FAST", "HIGH"]);
export type Priority = z.infer<typeof priority>;
export function paging(req: Request) {
  const p = z
    .object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(10),
      q: z.string().max(200).default(""),
      sort: z.enum(["newest", "oldest", "name", "deadline"]).default("newest"),
    })
    .parse(req.query);
  return { ...p, offset: (p.page - 1) * p.limit };
}
export function errorHandler(
  err: any,
  req: Request,
  res: Response,
  _next: NextFunction,
) {
  const statusCode =
    err instanceof ZodError
      ? 400
      : err.status ||
        (err.code === "23505"
          ? 409
          : err.code === "23503" || err.code === "23514" || err.code === "22P02"
            ? 400
            : err.code === "LIMIT_FILE_SIZE"
              ? 413
              : 500);
  const message =
    err instanceof ZodError
      ? err.issues
          .map((i: any) => `${i.path.join(".")}: ${i.message}`)
          .join("; ")
      : err.code === "23505"
        ? "Dữ liệu hoặc mã giao dịch đã tồn tại"
        : statusCode === 500
          ? "Có lỗi hệ thống. Vui lòng thử lại."
          : err.message;
  if (statusCode === 500)
    console.error(
      JSON.stringify({
        requestId: req.requestId,
        errorCode: err.code || err.name,
      }),
    );
  res.status(statusCode).json({ error: message, requestId: req.requestId });
}
