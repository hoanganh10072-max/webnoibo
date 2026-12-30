"use client";
import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { useAuth } from "@/components/shell";
import {
  Empty,
  ErrorBox,
  FormModal,
  Loading,
  PageTitle,
  SearchInput,
  Table,
  type Field,
} from "@/components/ui";
import { useData } from "@/hooks/use-data";
import { send } from "@/lib/api";
import { branchLabels, branchOptions, type Branch } from "@/lib/branches";

type Account = {
  id: string;
  name: string;
  email: string;
  code: string | null;
  department: string | null;
  position: string | null;
  branch: Branch | null;
  roles: string | null;
  role_ids: string[];
  admin_level: number;
  active: boolean;
  can_manage: boolean;
};

type Role = {
  id: string;
  name: string;
  admin_level: number;
  occupied: boolean;
};
type AccountForm = {
  title: string;
  fields: Field[];
  submit: (data: any) => Promise<any>;
};

export function EmployeeAccountsPage() {
  return (
    <>
      <PageTitle
        title="Quản lý tài khoản nhân viên"
        description="Tạo tài khoản đăng nhập, cập nhật thông tin và quản lý trạng thái tài khoản nhân viên."
      />
      <AccountManagement employeesOnly />
    </>
  );
}

export function AccountManagement({
  employeesOnly = false,
}: {
  employeesOnly?: boolean;
}) {
  const { can, user } = useAuth();
  const allowed = can("admin.manage");
  const showAccountDetails = !employeesOnly && user.adminLevel === 1;
  const users = useData<Account[]>(allowed ? "/admin/users" : null);
  const roles = useData<{ roles: Role[] }>(
    allowed && showAccountDetails ? "/admin/roles" : null,
  );
  const [form, setForm] = useState<AccountForm | null>(null);
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");

  if (!allowed)
    return <ErrorBox error="Bạn không có quyền quản lý tài khoản nhân viên." />;

  const query = search.trim().toLocaleLowerCase("vi");
  const accounts = (users.data ?? []).filter(
    (account) =>
      (!employeesOnly || account.admin_level === 0) &&
      [account.name, account.email, account.code].some((value) =>
        value?.toLocaleLowerCase("vi").includes(query),
      ),
  );
  const roleField = (account?: Account): Field => ({
    name: "role_ids",
    label: "Vai trò",
    type: "multiselect",
    options: (roles.data?.roles ?? [])
      .filter(
        (role) =>
          role.admin_level === 0 ||
          account?.role_ids.includes(role.id) ||
          !role.occupied,
      )
      .map((role) => ({ value: role.id, label: role.name })),
    value: account?.role_ids,
    hint: "Giữ Ctrl để chọn nhiều vai trò.",
  });

  const createAccount = () =>
    setForm({
      title: "Tạo tài khoản nhân viên",
      fields: [
        { name: "name", label: "Họ và tên" },
        { name: "email", label: "Email đăng nhập", type: "email" },
        {
          name: "password",
          label: "Mật khẩu ban đầu",
          type: "password",
          hint: "Tối thiểu 12 ký tự, bàn giao qua kênh riêng.",
        },
        {
          name: "branch",
          label: "Chi nhánh",
          options: branchOptions,
          required: !showAccountDetails,
          hint: showAccountDetails ? "Bắt buộc với tài khoản nhân viên." : undefined,
        },
        ...(showAccountDetails
          ? [
              roleField(),
              { name: "department", label: "Phòng ban", required: false },
              { name: "position", label: "Chức vụ", required: false },
            ]
          : []),
        { name: "phone", label: "Điện thoại", required: false },
      ],
      submit: (data) =>
        send("/admin/users", { ...data, branch: data.branch || undefined }),
    });

  const editAccount = (account: Account) =>
    setForm({
      title: "Cập nhật tài khoản",
      fields: [
        { name: "name", label: "Họ và tên", value: account.name },
        ...(showAccountDetails
          ? [
              roleField(account),
              {
                name: "department",
                label: "Phòng ban",
                required: false,
                value: account.department,
              },
              {
                name: "position",
                label: "Chức vụ",
                required: false,
                value: account.position,
              },
            ]
          : []),
        ...(account.admin_level === 1
          ? []
          : [
              {
                name: "branch",
                label: "Chi nhánh",
                options: branchOptions,
                value: account.branch,
                required: Boolean(account.branch),
              },
              {
                name: "active",
                label: "Tài khoản đang hoạt động",
                type: "checkbox",
                value: account.active,
                required: false,
              },
            ]),
      ],
      submit: (data) =>
        send(
          `/admin/users/${account.id}`,
          {
            ...data,
            active: account.admin_level === 1 || data.active,
            branch: data.branch || undefined,
          },
          "PATCH",
        ),
    });

  return (
    <>
      {notice && (
        <div className="success-box" role="status">
          {notice}
        </div>
      )}
      <section className="panel">
        <div className="panel-head">
          <h2>
            {employeesOnly ? "Tài khoản nhân viên" : "Tài khoản & nhân viên"}
          </h2>
          <button
            className="btn"
            onClick={createAccount}
            disabled={
              showAccountDetails && (!roles.data || Boolean(roles.error))
            }
          >
            <Plus size={17} /> Tạo tài khoản
          </button>
        </div>
        {employeesOnly && (
          <div className="filters">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Tìm theo tên, email hoặc mã nhân viên…"
            />
          </div>
        )}
        {users.error || roles.error ? (
          <ErrorBox
            error={users.error || roles.error}
            retry={() => {
              users.reload();
              roles.reload();
            }}
          />
        ) : users.loading || (showAccountDetails && roles.loading) ? (
          <Loading />
        ) : accounts.length ? (
          <Table
            headers={[
              "Nhân viên",
              "Email",
              "Chi nhánh",
              ...(showAccountDetails ? ["Vai trò", "Phòng ban"] : []),
              "Trạng thái",
              "",
            ]}
          >
            {accounts.map((account) => (
              <tr key={account.id}>
                <td>
                  <strong>{account.name}</strong>
                  <small className="stage-name">{account.code}</small>
                </td>
                <td>{account.email}</td>
                <td>{account.branch ? branchLabels[account.branch] : "—"}</td>
                {showAccountDetails && (
                  <>
                    <td>{account.roles}</td>
                    <td>{account.department}</td>
                  </>
                )}
                <td>
                  <span
                    className={`badge ${account.active ? "badge-completed" : "badge-cancelled"}`}
                  >
                    {account.active ? "Hoạt động" : "Đã khóa"}
                  </span>
                </td>
                <td>
                  {account.can_manage ? (
                    <button
                      className="icon-btn"
                      aria-label={`Sửa tài khoản ${account.name}`}
                      onClick={() => editAccount(account)}
                    >
                      <Pencil size={17} />
                    </button>
                  ) : (
                    <small>Admin tổng quản lý</small>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty
            text={
              query ? "Không tìm thấy tài khoản phù hợp" : "Chưa có tài khoản"
            }
            hint=""
          />
        )}
      </section>
      {form && (
        <FormModal
          title={form.title}
          fields={form.fields}
          onSubmit={async (data) => {
            await form.submit(data);
            setNotice("Đã lưu thay đổi.");
            users.reload();
            roles.reload();
          }}
          onClose={() => setForm(null)}
        />
      )}
    </>
  );
}
