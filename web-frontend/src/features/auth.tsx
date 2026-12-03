"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  LockKeyhole,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { api, send } from "@/lib/api";
import { ErrorBox } from "@/components/ui";
export function AuthPage({ mode }: { mode: "login" | "forgot" | "reset" }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [show, setShow] = useState(false);
  const router = useRouter();
  const preview = process.env.NEXT_PUBLIC_KUN_NETLIFY_PREVIEW === "true";
  return (
    <div className="auth-page">
      <section className="auth-form" aria-labelledby="auth-title">
        <div className="auth-panel">
          <div className="brand auth-brand">
            <Image
              className="brand-logo"
              src="/images/kun-global-logo.webp"
              width={192}
              height={194}
              alt=""
              loading="eager"
              unoptimized
            />
            <span>
              KUN GLOBAL<small>QUẢN TRỊ NỘI BỘ</small>
            </span>
          </div>
          <h1 id="auth-title">
            {preview
              ? "Bản xem trước"
              : mode === "login"
                ? "Đăng nhập"
                : mode === "forgot"
                  ? "Quên mật khẩu"
                  : "Đặt lại mật khẩu"}
          </h1>
          <p className="auth-intro">
            {preview
              ? "Máy chủ dữ liệu chưa được kết nối. Đăng nhập sẽ mở khi máy chủ sẵn sàng."
              : mode === "login"
                ? "Sử dụng tài khoản được quản trị viên cấp."
                : "Nhập thông tin để khôi phục quyền truy cập."}
          </p>
          {!preview &&
            (message ? (
              <div className="success-box">
                {message}
                <Link href="/login">Quay lại đăng nhập</Link>
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  setError("");
                  const f = new FormData(e.currentTarget);
                  try {
                    if (mode === "login") {
                      await send("/auth/login", {
                        email: f.get("email"),
                        password: f.get("password"),
                      });
                      const session = await api("/auth/me");
                      const p: string[] = session.user.permissions;
                      router.replace(
                        p.includes("cases.read") ||
                          (session.user.adminLevel === 0 &&
                            p.includes("tasks.read"))
                          ? "/dashboard"
                          : p.includes("employees.read")
                            ? "/employees"
                            : p.includes("commissions.read")
                              ? "/commissions"
                              : "/account",
                      );
                    } else if (mode === "forgot") {
                      const r = await send("/auth/forgot-password", {
                        email: f.get("email"),
                      });
                      setMessage(r.message);
                    } else {
                      const token = new URLSearchParams(
                        window.location.search,
                      ).get("token");
                      await send("/auth/reset-password", {
                        token,
                        password: f.get("password"),
                      });
                      setMessage(
                        "Mật khẩu đã được cập nhật. Vui lòng đăng nhập lại.",
                      );
                    }
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {mode !== "reset" && (
                  <div className="auth-field">
                    <label htmlFor="auth-account">
                      {mode === "login" ? "Tài khoản" : "Email"}
                    </label>
                    <div className="auth-input">
                      <UserRound
                        className="auth-input-icon"
                        size={19}
                        aria-hidden="true"
                      />
                      <input
                        id="auth-account"
                        type={mode === "login" ? "text" : "email"}
                        inputMode="email"
                        autoCapitalize="none"
                        spellCheck={false}
                        name="email"
                        required
                        autoComplete="username"
                        placeholder={
                          mode === "login"
                            ? "Tên đăng nhập hoặc email"
                            : "ten@congty.vn"
                        }
                      />
                    </div>
                  </div>
                )}
                {mode !== "forgot" && (
                  <div className="auth-field">
                    <label htmlFor="auth-password">
                      {mode === "reset" ? "Mật khẩu mới" : "Mật khẩu"}
                    </label>
                    <div className="auth-input password-field">
                      <LockKeyhole
                        className="auth-input-icon"
                        size={19}
                        aria-hidden="true"
                      />
                      <input
                        id="auth-password"
                        type={show ? "text" : "password"}
                        name="password"
                        minLength={mode === "reset" ? 12 : undefined}
                        maxLength={128}
                        required
                        autoComplete={
                          mode === "login" ? "current-password" : "new-password"
                        }
                        placeholder={
                          mode === "reset"
                            ? "Tối thiểu 12 ký tự"
                            : "Nhập mật khẩu"
                        }
                      />
                      <button
                        type="button"
                        aria-label={show ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                        aria-controls="auth-password"
                        onClick={() => setShow((visible) => !visible)}
                      >
                        {show ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                  </div>
                )}
                {mode === "login" && (
                  <Link className="forgot-link" href="/forgot-password">
                    Quên mật khẩu?
                  </Link>
                )}
                {error && <ErrorBox error={error} />}
                <button
                  type="submit"
                  className="btn auth-submit"
                  disabled={busy}
                >
                  {busy
                    ? "Đang xử lý…"
                    : mode === "login"
                      ? "Đăng nhập"
                      : mode === "forgot"
                        ? "Gửi hướng dẫn"
                        : "Cập nhật mật khẩu"}
                  {!busy && <ArrowRight size={19} aria-hidden="true" />}
                </button>
              </form>
            ))}
          {!preview && !message && mode !== "login" && (
            <Link className="auth-return" href="/login">
              <ArrowLeft size={16} aria-hidden="true" />
              Quay lại đăng nhập
            </Link>
          )}
          <div className="auth-note">
            <ShieldCheck size={19} aria-hidden="true" />
            Chỉ dành cho người dùng được cấp quyền truy cập.
          </div>
        </div>
      </section>
      <aside className="auth-story">
        <div className="auth-story-copy">
          <h2>Quản lý hồ sơ và công việc</h2>
          <p>Tiếp nhận hồ sơ, phân công và theo dõi tiến độ xử lý.</p>
        </div>
      </aside>
    </div>
  );
}
