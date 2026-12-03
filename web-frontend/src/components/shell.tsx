"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  LayoutDashboard,
  Users,
  FolderOpen,
  ListTodo,
  ContactRound,
  ChartNoAxesCombined,
  CalendarDays,
  Settings,
  History,
  Bell,
  LogOut,
  Menu,
  X,
  ChevronDown,
  ShieldCheck,
  PanelLeftClose,
  ClipboardList,
  MessageCircleQuestion,
} from "lucide-react";
import { api, send } from "@/lib/api";
import { branchOptions, defaultBranch, type Branch } from "@/lib/branches";
import { ErrorBox, Loading } from "./ui";
type User = {
  id: string;
  name: string;
  email: string;
  permissions: string[];
  scope: string;
  roles: string[];
  adminLevel: 0 | 1 | 2;
};
const AuthContext = createContext<{
  user: User;
  can: (p: string) => boolean;
  demo: boolean;
  branch: Branch | null;
}>({
  user: {
    id: "",
    name: "",
    email: "",
    permissions: [],
    scope: "",
    roles: [],
    adminLevel: 0,
  },
  can: () => false,
  demo: false,
  branch: null,
});
export const useAuth = () => useContext(AuthContext);
const navigation = [
  {
    path: "/dashboard",
    label: "Tổng quan",
    icon: LayoutDashboard,
    permission: "cases.read",
    employee: true,
  },
  {
    path: "/customers",
    label: "Khách hàng",
    icon: Users,
    permission: "customers.read",
    employee: true,
  },
  {
    path: "/cases",
    label: "Hồ sơ",
    icon: FolderOpen,
    permission: "cases.read",
    employee: true,
    employeeOnly: true,
  },
  {
    path: "/tasks",
    label: "Công việc",
    icon: ListTodo,
    permission: "tasks.read",
  },
  {
    path: "/work-reports",
    label: "Báo cáo công việc",
    icon: ClipboardList,
    permission: "task_reports.read",
    employee: true,
    employeeOnly: true,
  },
  {
    path: "/task-issues",
    label: "Trục trặc công việc",
    employeeLabel: "Việc sự cố",
    icon: MessageCircleQuestion,
    permission: "task_reports.read",
    employee: true,
  },
  {
    path: "/employees",
    label: "Quản lý tài khoản nhân viên",
    icon: ContactRound,
    permission: "admin.manage",
  },
  {
    path: "/revenue",
    label: "Doanh số & báo cáo",
    icon: ChartNoAxesCombined,
    permission: "reports.read",
  },
  {
    path: "/submission-calendar",
    label: "Lịch nộp",
    icon: CalendarDays,
    permission: "cases.read",
  },
];
export function Shell({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<{ user: User; demo: boolean } | null>(
      null,
    ),
    [error, setError] = useState(""),
    [open, setOpen] = useState(false),
    [branch, setBranch] = useState<Branch>(defaultBranch),
    [unread, setUnread] = useState(0);
  const pathname = usePathname(),
    router = useRouter();
  useEffect(() => {
    api("/auth/me")
      .then((data) => {
        const saved = sessionStorage.getItem(`kun-branch:${data.user.id}`);
        setBranch(
          branchOptions.find((option) => option.value === saved)?.value ??
            defaultBranch,
        );
        setSession(data);
      })
      .catch((e) => {
        if (e.status === 401) router.replace("/login");
        else setError(e.message);
      });
  }, [router]);
  useEffect(() => {
    if (session)
      void api<any[]>("/notifications")
        .then((n) => setUnread(n.filter((x) => !x.read_at).length))
        .catch(() => {});
  }, [session, pathname]);
  const employee = session?.user.adminLevel === 0;
  let movedPage: string | null = null;
  if (
    employee &&
    pathname === "/tasks" &&
    session.user.permissions.includes("task_reports.read")
  )
    movedPage = "/work-reports";
  else if (session && !employee && pathname === "/work-reports")
    movedPage = "/tasks";
  else if (session?.user.adminLevel === 2 && pathname === "/settings")
    movedPage = "/employees";
  else if (session && pathname === "/commissions")
    movedPage = employee ? "/dashboard" : "/submission-calendar";
  useEffect(() => {
    if (movedPage) router.replace(movedPage);
  }, [movedPage, router]);
  if (error)
    return <ErrorBox error={error} retry={() => window.location.reload()} />;
  if (!session || movedPage) return <Loading />;
  const can = (p: string) => session.user.permissions.includes(p);
  const showSettings = session.user.adminLevel === 1 && can("admin.manage");
  const showAudit = can("audit.read");
  const menu = navigation
    .filter(
      (n) =>
        (!employee || n.employee) &&
        (employee || !n.employeeOnly) &&
        (can(n.permission) ||
          (employee && n.path === "/dashboard" && can("tasks.read"))),
    )
    .map((n) => ({ ...n, label: (employee && n.employeeLabel) || n.label }));
  const active = menu.find((n) => pathname.startsWith(n.path));
  const sectionLabel =
    active?.label ??
    (pathname.split("/")[1] === "cases" ? "Hồ sơ" : "Hệ thống");
  const activeBranch = employee ? null : branch;
  const chooseBranch = (next: Branch) => {
    setOpen(false);
    if (next === branch) return;
    sessionStorage.setItem(`kun-branch:${session.user.id}`, next);
    setBranch(next);
    if (pathname.startsWith("/cases/")) router.push("/cases");
    if (pathname.startsWith("/task-issues/")) router.push("/task-issues");
  };
  return (
    <AuthContext.Provider value={{ ...session, can, branch: activeBranch }}>
      <div className="app-shell">
        <aside className={open ? "sidebar open" : "sidebar"}>
          <Link className="brand" href="/dashboard">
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
          </Link>
          {activeBranch && (
            <div className="branch-picker" role="group" aria-label="Chi nhánh">
              {branchOptions.map(({ value, label }) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={value === activeBranch}
                  onClick={() => chooseBranch(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <button
            className="mobile-close icon-btn"
            aria-label="Đóng menu"
            onClick={() => setOpen(false)}
          >
            <X />
          </button>
          <div className="workspace-label">KHÔNG GIAN LÀM VIỆC</div>
          <nav>
            {menu.map((n) => (
              <Link
                onClick={() => setOpen(false)}
                className={
                  pathname.startsWith(n.path) ? "nav-item active" : "nav-item"
                }
                key={n.path}
                href={n.path}
              >
                <n.icon size={20} />
                {n.label}
              </Link>
            ))}
          </nav>
          {!employee && (
            <div className="sidebar-bottom">
              {(showAudit || showSettings) && (
                <div className="workspace-label">HỆ THỐNG</div>
              )}
              {showAudit && (
                <Link
                  className={`nav-item ${pathname === "/audit" ? "active" : ""}`}
                  href="/audit"
                >
                  <History size={20} />
                  Nhật ký hoạt động
                </Link>
              )}
              {showSettings && (
                <Link
                  className={`nav-item ${pathname === "/settings" ? "active" : ""}`}
                  href="/settings"
                >
                  <Settings size={20} />
                  Cấu hình
                </Link>
              )}
              <div className="workspace-status">
                <ShieldCheck size={17} />
                <span>
                  Không gian nội bộ
                  <small>
                    {session.demo
                      ? "Môi trường minh họa"
                      : "Quyền truy cập được kiểm soát"}
                  </small>
                </span>
              </div>
            </div>
          )}
        </aside>
        {open && (
          <div className="mobile-backdrop" onClick={() => setOpen(false)} />
        )}
        <div className="main-column">
          <header className="topbar">
            <div className="breadcrumb">
              <button
                className="icon-btn"
                aria-label="Mở menu"
                onClick={() => setOpen(!open)}
              >
                <Menu size={20} />
              </button>
              <PanelLeftClose size={18} className="desktop-only" />
              <span>Không gian làm việc</span>
              <span className="crumb-slash">/</span>
              <strong>{sectionLabel}</strong>
            </div>
            <div className="topbar-actions">
              {session.demo && (
                <span className="demo-label">Dữ liệu minh họa</span>
              )}
              <Link
                className="notification-button icon-btn"
                href="/notifications"
                aria-label="Thông báo"
              >
                <Bell size={20} />
                {unread > 0 && <i>{unread}</i>}
              </Link>
              <Link className="user-menu" href="/account">
                <span className="avatar">
                  {session.user.name.split(" ").slice(-1)[0].slice(0, 1)}
                </span>
                <span>
                  {session.user.name}
                  <small>{session.user.roles[0]}</small>
                </span>
                <ChevronDown size={15} />
              </Link>
              <button
                className="icon-btn"
                aria-label="Đăng xuất"
                onClick={async () => {
                  await send("/auth/logout", {});
                  router.replace("/login");
                }}
              >
                <LogOut size={18} />
              </button>
            </div>
          </header>
          <main key={activeBranch ?? "workspace"}>{children}</main>
          <footer>
            KUN GLOBAL <span>Hệ thống quản trị doanh nghiệp</span>
            <span>Asia/Ho_Chi_Minh · VND</span>
          </footer>
        </div>
      </div>
    </AuthContext.Provider>
  );
}
