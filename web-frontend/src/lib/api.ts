let csrfToken = "";
export const apiPath = (path: string) =>
  (process.env.NEXT_PUBLIC_API_PREFIX || "/api") + path;

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function api<T = any>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!(options.body instanceof FormData) && options.body)
    headers.set("Content-Type", "application/json");
  if (csrfToken) headers.set("X-CSRF-Token", csrfToken);
  const response = await fetch(apiPath(path), {
    ...options,
    headers,
    credentials: "same-origin",
    cache: "no-store",
  });
  const data = await response
    .json()
    .catch(() => ({ error: "Không thể đọc phản hồi máy chủ" }));
  if (!response.ok)
    throw new ApiError(
      data.error || "Không thể thực hiện thao tác",
      response.status,
    );
  if (data.csrfToken) csrfToken = data.csrfToken;
  if (data.user?.csrfToken) csrfToken = data.user.csrfToken;
  return data;
}
export const send = (path: string, data: any, method = "POST") =>
  api(path, { method, body: JSON.stringify(data) });
export const vnd = (v: string | number | undefined) =>
  new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(BigInt(v || 0));
export const number = (v: number) => new Intl.NumberFormat("vi-VN").format(v);
export const caseTimeSlots = { AM: "Sáng", PM: "Chiều" } as const;
export const day = (v: string | undefined | null) =>
  v
    ? new Intl.DateTimeFormat("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).format(new Date(v.length === 10 ? v + "T00:00:00+07:00" : v))
    : "—";
export const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export function params(values: Record<string, any>) {
  const p = new URLSearchParams();
  Object.entries(values).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  });
  return p.toString();
}
export const labels: Record<string, string> = {
  PREPARING: "Chuẩn bị hồ sơ",
  PROCESSING: "Đang xử lý",
  WAITING: "Chờ xử lý",
  COMPLETED: "Hoàn thành",
  CANCELLED: "Đã hủy",
  ARCHIVED: "Đã lưu trữ",
  PERSONAL: "Khách hàng",
  BUSINESS: "Công ty",
  ESTIMATED: "Dự kiến",
  PENDING: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  PAID: "Đã thanh toán",
  REJECTED: "Từ chối",
  DECLINED: "Đã từ chối",
  MISSING: "Cần bổ sung",
  RECEIVED: "Đã nhận",
  REVIEW: "Cần kiểm tra",
  VALID: "Hợp lệ",
  INVALID: "Không hợp lệ",
  HIGH: "Gấp",
  FAST: "Nhanh",
  NORMAL: "Thường",
  LOW: "Thấp",
  BANK: "Chuyển khoản",
  CASH: "Tiền mặt",
  OTHER: "Khác",
  ALL: "Toàn bộ dữ liệu",
  ASSIGNED: "Dữ liệu được giao",
  REVENUE: "Doanh thu ghi nhận",
  GROSS_PROFIT: "Lợi nhuận gộp",
  FIXED: "Số tiền cố định",
};
