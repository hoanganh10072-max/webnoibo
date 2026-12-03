"use client";
import { useState } from "react";
import { Pencil } from "lucide-react";
import { send, vnd, day, labels, today } from "@/lib/api";
import { useData } from "@/hooks/use-data";
import { useAuth } from "@/components/shell";
import {
  PageTitle,
  Table,
  Loading,
  ErrorBox,
  Badge,
  FormModal,
  type Field,
} from "@/components/ui";
import { AccountManagement } from "./account-management";
type FormConfig = {
  title: string;
  fields: Field[];
  submit: (d: any) => Promise<any>;
};
const opts = (r: any[] = []) => r.map((x) => ({ value: x.id, label: x.name }));
export function SettingsPage() {
  const { can, user } = useAuth();
  const root = user.adminLevel === 1;
  const [tab, setTab] = useState("accounts"),
    [form, setForm] = useState<FormConfig | null>(null),
    [notice, setNotice] = useState("");
  const roles = useData(
      root && can("admin.manage") && tab === "roles" ? "/admin/roles" : null,
    ),
    catalog = useData("/catalog"),
    settings = useData(root ? "/admin/settings" : null),
    rules = useData(can("commissions.read") ? "/commission-rules" : null);
  if (!can("admin.manage"))
    return <ErrorBox error="Bạn không có quyền quản trị hệ thống." />;
  const refresh = () => {
    roles.reload();
    catalog.reload();
    settings.reload();
    rules.reload();
  };
  return (
    <>
      <PageTitle
        title="Cấu hình hệ thống"
        description="Quản lý tài khoản, phân quyền, danh mục và quy tắc nghiệp vụ."
      />
      <div className="info-line">
        {root
          ? "Admin tổng: toàn quyền; mỗi cấp quản trị chỉ có một tài khoản."
          : "Admin cấp 2: tiếp nhận hồ sơ, đăng dịch vụ khách hàng và phân công nhân viên. Admin tổng theo dõi toàn bộ tiến trình và quản trị hệ thống."}
      </div>
      {notice && <div className="success-box">{notice}</div>}
      <div className="tabs">
        {[
          ["accounts", "Tài khoản"],
          ["roles", "Vai trò & quyền"],
          ["catalog", "Danh mục"],
          ["rules", "Quy tắc hoa hồng"],
          ["policy", "Chính sách tài chính"],
        ]
          .filter(
            ([key]) => root || !["roles", "policy", "rules"].includes(key),
          )
          .map(([key, label]) => (
            <button
              key={key}
              className={tab === key ? "active" : ""}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
      </div>
      {tab === "accounts" && <AccountManagement />}
      {root && tab === "roles" && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Vai trò & quyền truy cập</h2>
              <p>
                Quyền được kiểm tra tại API. Phạm vi áp dụng cho hồ sơ và dữ
                liệu liên quan.
              </p>
            </div>
            <button
              className="btn"
              onClick={() =>
                setForm({
                  title: "Tạo vai trò",
                  fields: [
                    { name: "name", label: "Tên vai trò" },
                    {
                      name: "scope",
                      label: "Phạm vi dữ liệu",
                      options: [
                        { value: "ASSIGNED", label: "Hồ sơ được giao" },
                      ],
                    },
                    {
                      name: "permissions",
                      label: "Quyền hành động",
                      type: "multiselect",
                      options:
                        roles.data?.permissions
                          .filter((p: any) =>
                            roles.data.employeePermissions.includes(p.code),
                          )
                          .map((p: any) => ({
                            value: p.code,
                            label: p.code,
                          })) || [],
                      hint: "Chọn nhiều quyền bằng Ctrl.",
                    },
                  ],
                  submit: (d) => send("/admin/roles", d),
                })
              }
            >
              Thêm vai trò
            </button>
          </div>
          {roles.error ? (
            <ErrorBox error={roles.error} />
          ) : roles.loading || !roles.data ? (
            <Loading />
          ) : (
            <Table headers={["Vai trò", "Phạm vi", "Quyền", ""]}>
              {roles.data.roles.map((r: any) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.name}</strong>
                  </td>
                  <td>
                    <Badge value={r.scope} />
                  </td>
                  <td>
                    <div className="permission-list">
                      {r.permissions.map((p: string) => (
                        <span className="code-tag" key={p}>
                          {p}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>
                    {r.admin_level === 0 && (
                      <button
                        className="icon-btn"
                        aria-label={"Sửa quyền " + r.name}
                        onClick={() =>
                          setForm({
                            title: "Cập nhật quyền " + r.name,
                            fields: [
                              {
                                name: "scope",
                                label: "Phạm vi dữ liệu",
                                value: r.scope,
                                options: [
                                  {
                                    value: "ASSIGNED",
                                    label: "Hồ sơ được giao",
                                  },
                                ],
                              },
                              {
                                name: "permissions",
                                label: "Quyền hành động",
                                type: "multiselect",
                                value: r.permissions,
                                options: roles.data.permissions
                                  .filter((p: any) =>
                                    roles.data.employeePermissions.includes(
                                      p.code,
                                    ),
                                  )
                                  .map((p: any) => ({
                                    value: p.code,
                                    label: p.code,
                                  })),
                              },
                            ],
                            submit: (d) =>
                              send("/admin/roles/" + r.id, d, "PATCH"),
                          })
                        }
                      >
                        <Pencil size={17} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </section>
      )}
      {tab === "catalog" && (
        <>
          {[
            ["services", "Dịch vụ"],
            ["caseTypes", "Loại hồ sơ"],
            ["expenseCategories", "Loại chi phí"],
          ]
            .filter(([key]) => root || key !== "expenseCategories")
            .map(([key, title]) => (
              <section className="panel" key={key}>
                <div className="panel-head">
                  <h2>{title}</h2>
                  <button
                    className="btn secondary"
                    onClick={() =>
                      setForm({
                        title: "Thêm " + title.toLowerCase(),
                        fields: [
                          { name: "name", label: "Tên" },
                          ...(key === "services"
                            ? [
                                {
                                  name: "default_price",
                                  label: "Giá tham khảo (VND)",
                                  type: "number",
                                  value: "0",
                                },
                                {
                                  name: "description",
                                  label: "Mô tả",
                                  type: "textarea",
                                  required: false,
                                },
                              ]
                            : []),
                        ],
                        submit: (d) => send("/admin/catalog/" + key, d),
                      })
                    }
                  >
                    Thêm mới
                  </button>
                </div>
                {catalog.loading ? (
                  <Loading />
                ) : catalog.error ? (
                  <ErrorBox error={catalog.error} />
                ) : (
                  <Table
                    headers={[
                      "Tên",
                      ...(key === "services" ? ["Giá tham khảo"] : []),
                      "Trạng thái",
                      "",
                    ]}
                  >
                    {catalog.data[key].map((s: any) => (
                      <tr key={s.id}>
                        <td>
                          <strong>{s.name}</strong>
                          <small className="stage-name">{s.description}</small>
                        </td>
                        {key === "services" && <td>{vnd(s.default_price)}</td>}
                        <td>{s.active ? "Đang dùng" : "Ngừng dùng"}</td>
                        <td>
                          <button
                            className="icon-btn"
                            aria-label={"Sửa danh mục " + s.name}
                            onClick={() =>
                              setForm({
                                title: "Sửa " + s.name,
                                fields: [
                                  { name: "name", label: "Tên", value: s.name },
                                  ...(key === "services"
                                    ? [
                                        {
                                          name: "default_price",
                                          label: "Giá tham khảo (VND)",
                                          type: "number",
                                          value: s.default_price,
                                        },
                                        {
                                          name: "description",
                                          label: "Mô tả",
                                          type: "textarea",
                                          required: false,
                                          value: s.description,
                                        },
                                      ]
                                    : []),
                                  {
                                    name: "active",
                                    label: "Đang sử dụng",
                                    type: "checkbox",
                                    value: s.active,
                                    required: false,
                                  },
                                ],
                                submit: (d) =>
                                  send(
                                    "/admin/catalog/" + key + "/" + s.id,
                                    d,
                                    "PATCH",
                                  ),
                              })
                            }
                          >
                            <Pencil size={17} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </Table>
                )}
              </section>
            ))}
        </>
      )}
      {tab === "rules" && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Các phiên bản quy tắc</h2>
              <p>
                Tạo phiên bản mới khi thay đổi. Hoa hồng quá khứ giữ nguyên
                snapshot.
              </p>
            </div>
            <button
              className="btn"
              onClick={() =>
                setForm({
                  title: "Thêm phiên bản quy tắc",
                  fields: [
                    { name: "name", label: "Tên quy tắc" },
                    {
                      name: "catalog_id",
                      label: "Áp dụng dịch vụ",
                      options: opts(catalog.data?.services),
                    },
                    {
                      name: "basis",
                      label: "Cơ sở tính",
                      options: ["REVENUE", "GROSS_PROFIT", "FIXED"].map(
                        (value) => ({ value, label: labels[value] }),
                      ),
                    },
                    {
                      name: "rate_bps",
                      label: "Tỷ lệ (basis points)",
                      type: "number",
                      value: "1000",
                      min: "0",
                      max: "10000",
                      hint: "1000 = 10%; 100 = 1%; 1 = 0,01%.",
                    },
                    {
                      name: "fixed_amount",
                      label: "Số tiền cố định (VND)",
                      type: "number",
                      value: "0",
                    },
                    {
                      name: "effective_from",
                      label: "Có hiệu lực từ",
                      type: "date",
                      value: today(),
                    },
                    {
                      name: "effective_to",
                      label: "Hết hiệu lực",
                      type: "date",
                      required: false,
                    },
                    {
                      name: "demo",
                      label: "Quy tắc minh họa",
                      type: "checkbox",
                      value: true,
                      required: false,
                    },
                  ],
                  submit: (d) =>
                    send("/commission-rules", {
                      ...d,
                      rate_bps: Number(d.rate_bps),
                      effective_to: d.effective_to || null,
                    }),
                })
              }
            >
              Tạo phiên bản
            </button>
          </div>
          {rules.loading ? (
            <Loading />
          ) : rules.error ? (
            <ErrorBox error={rules.error} />
          ) : (
            <Table
              headers={[
                "Quy tắc",
                "Dịch vụ",
                "Cơ sở",
                "Tỷ lệ / Cố định",
                "Hiệu lực",
                "Loại",
              ]}
            >
              {rules.data?.map((r: any) => (
                <tr key={r.id}>
                  <td>{r.name}</td>
                  <td>{r.service_name}</td>
                  <td>{labels[r.basis]}</td>
                  <td>
                    {r.basis === "FIXED"
                      ? vnd(r.fixed_amount)
                      : r.rate_bps / 100 + "%"}
                  </td>
                  <td>
                    {day(r.effective_from)} – {day(r.effective_to)}
                  </td>
                  <td>{r.demo ? "Minh họa" : "Thực tế"}</td>
                </tr>
              ))}
            </Table>
          )}
        </section>
      )}
      {root && tab === "policy" && (
        <section className="panel policy-panel">
          <h2>Chính sách tài chính</h2>
          <p>
            Doanh thu ghi nhận bằng bút toán thủ công có căn cứ. Tiền thu và
            hoàn tiền được theo dõi riêng. Chi phí có cờ xác định đã nằm trong
            giá vốn.
          </p>
          <p>
            Hoa hồng đề nghị duyệt khi đầu việc hoàn thành. Tỷ lệ dùng basis
            points, làm tròn nửa lên đơn vị VND. Bản ghi lưu cơ sở và quy tắc
            tại thời điểm tính.
          </p>
          {settings.error ? (
            <ErrorBox error={settings.error} />
          ) : settings.loading ? (
            <Loading />
          ) : (
            settings.data.map((s: any) => (
              <div className="setting-row" key={s.key}>
                <div>
                  <strong>
                    {s.key === "finance_policy"
                      ? "Xác nhận chính sách"
                      : s.key === "case_prefix"
                        ? "Tiền tố mã hồ sơ"
                        : "Dữ liệu minh họa"}
                  </strong>
                  <p>
                    {s.key === "finance_policy"
                      ? s.value.confirmed
                        ? "Đã xác nhận chính sách tài chính"
                        : "Chưa xác nhận. Production chặn duyệt và thanh toán hoa hồng."
                      : String(s.value)}
                  </p>
                </div>
                {s.key === "finance_policy" && (
                  <button
                    className="btn secondary"
                    onClick={() =>
                      setForm({
                        title: "Xác nhận chính sách tài chính",
                        fields: [
                          {
                            name: "confirmed",
                            label:
                              "Tôi đã xác nhận chính sách nêu trên cho doanh nghiệp",
                            type: "checkbox",
                            value: s.value.confirmed,
                            required: false,
                          },
                        ],
                        submit: (d) =>
                          send(
                            "/admin/settings/finance_policy",
                            { value: { ...s.value, confirmed: d.confirmed } },
                            "PUT",
                          ),
                      })
                    }
                  >
                    Cập nhật
                  </button>
                )}
                {s.key === "case_prefix" && (
                  <button
                    className="btn secondary"
                    onClick={() =>
                      setForm({
                        title: "Tiền tố mã hồ sơ",
                        fields: [
                          {
                            name: "value",
                            label: "Tiền tố",
                            value: s.value,
                            hint: "2–8 ký tự viết hoa hoặc chữ số.",
                          },
                        ],
                        submit: (d) =>
                          send("/admin/settings/case_prefix", d, "PUT"),
                      })
                    }
                  >
                    Sửa
                  </button>
                )}
              </div>
            ))
          )}
        </section>
      )}
      {form && (
        <FormModal
          title={form.title}
          fields={form.fields}
          onSubmit={async (d) => {
            await form.submit(d);
            setNotice("Đã lưu thay đổi.");
            refresh();
          }}
          onClose={() => setForm(null)}
        />
      )}
    </>
  );
}
