"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  X,
  Search,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  Inbox,
  LoaderCircle,
  Plus,
  CalendarDays,
} from "lucide-react";
import { api, labels } from "@/lib/api";
import { useData, useDebounce } from "@/hooks/use-data";
export function Badge({ value }: { value: string }) {
  return (
    <span className={`badge badge-${value?.toLowerCase()}`}>
      {labels[value] || value}
    </span>
  );
}
export function Empty({
  text = "Chưa có dữ liệu",
  hint = "Thử thay đổi bộ lọc hoặc thêm bản ghi mới.",
  children,
}: {
  text?: string;
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <Inbox size={30} />
      <strong>{text}</strong>
      {hint && <span>{hint}</span>}
      {children}
    </div>
  );
}
export function ErrorBox({
  error,
  retry,
}: {
  error: string;
  retry?: () => void;
}) {
  return (
    <div className="error-box" role="alert">
      <AlertCircle size={20} />
      <span>{error}</span>
      {retry && (
        <button className="btn secondary" onClick={retry}>
          Thử lại
        </button>
      )}
    </div>
  );
}
export function Loading() {
  return (
    <div className="loading">
      <LoaderCircle className="spin" />
      Đang tải dữ liệu…
    </div>
  );
}
export function PageTitle({
  eyebrow,
  title,
  description,
  action,
  illustrated = false,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  action?: ReactNode;
  illustrated?: boolean;
}) {
  return (
    <div
      className={
        illustrated ? "page-heading page-heading-illustrated" : "page-heading"
      }
    >
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}
export function AddButton({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button className="btn" onClick={onClick}>
      <Plus size={18} />
      {children}
    </button>
  );
}
export function SearchInput({
  value,
  onChange,
  placeholder = "Tìm kiếm…",
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="search">
      <Search size={18} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
export function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{label}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
export function Pager({
  page,
  total,
  limit = 10,
  onChange,
}: {
  page: number;
  total: number;
  limit?: number;
  onChange: (v: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / limit));
  return (
    <div className="pager">
      <span>
        {total
          ? `${(page - 1) * limit + 1}–${Math.min(page * limit, total)}`
          : "0"}{" "}
        / {total} bản ghi
      </span>
      <div>
        <button
          aria-label="Trang trước"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
        >
          <ChevronLeft size={17} />
        </button>
        {Array.from(
          { length: Math.min(pages, 5) },
          (_, i) => Math.max(1, Math.min(page - 2, pages - 4)) + i,
        ).map((n) => (
          <button
            key={n}
            className={page === n ? "selected" : ""}
            onClick={() => onChange(n)}
          >
            {n}
          </button>
        ))}
        <button
          aria-label="Trang sau"
          disabled={page >= pages}
          onClick={() => onChange(page + 1)}
        >
          <ChevronRight size={17} />
        </button>
      </div>
    </div>
  );
}
export type Field = {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  readOnly?: boolean;
  options?: { value: string; label: string }[];
  hidePlaceholder?: boolean;
  value?: any;
  hint?: string;
  min?: string;
  max?: string;
  inputMode?: "numeric";
  source?: string;
  autocomplete?: boolean;
  optionLabel?: (row: any) => string;
  selectedOption?: { id: string; name: string };
  showWhen?: { name: string; value: string };
};
type AutocompleteOption = { id: string; name: string; code?: string };

function RemoteAutocomplete({ field }: { field: Field }) {
  const inputId = useId();
  const listId = `${inputId}-results`;
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(field.selectedOption?.name ?? "");
  const [selectedId, setSelectedId] = useState(field.selectedOption?.id ?? "");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [results, setResults] = useState<{
    query: string;
    items: AutocompleteOption[];
    error?: string;
  }>();
  const query = selectedId ? "" : text.trim();
  const debounced = useDebounce(query);
  const source = field.source;

  useEffect(() => {
    if (!open || !source) return;
    const controller = new AbortController();
    const separator = source.includes("?") ? "&" : "?";
    const url = `${source}${separator}limit=20&q=${encodeURIComponent(debounced)}`;
    void api<{ items: AutocompleteOption[] }>(url, {
      signal: controller.signal,
    }).then(
      ({ items }) => {
        if (!controller.signal.aborted) setResults({ query: debounced, items });
      },
      (error: Error) => {
        if (!controller.signal.aborted)
          setResults({ query: debounced, items: [], error: error.message });
      },
    );
    return () => controller.abort();
  }, [source, open, debounced]);

  const current = results?.query === query ? results : undefined;
  const choices = current?.items ?? [];
  const optionId = (id: string) => `${listId}-${id}`;
  const close = () => {
    setOpen(false);
    setActiveIndex(-1);
  };
  const choose = (choice: AutocompleteOption) => {
    setSelectedId(choice.id);
    setText(choice.name);
    input.current?.setCustomValidity("");
    close();
  };

  return (
    <div className="form-autocomplete">
      <label htmlFor={inputId}>{field.label}</label>
      <input
        ref={input}
        id={inputId}
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={
          open && choices[activeIndex]
            ? optionId(choices[activeIndex].id)
            : undefined
        }
        placeholder="Nhập tên hoặc mã để tìm…"
        autoComplete="off"
        required={field.required !== false}
        value={text}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={close}
        onChange={(event) => {
          const value = event.target.value;
          setText(value);
          setSelectedId("");
          setActiveIndex(-1);
          setOpen(true);
          event.target.setCustomValidity(
            value.trim()
              ? "Chọn công ty trong danh sách gợi ý hoặc xóa nội dung đã nhập."
              : "",
          );
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            close();
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            if (!choices.length) return;
            const lastIndex = choices.length - 1;
            const nextIndex =
              event.key === "ArrowDown"
                ? Math.min(activeIndex + 1, lastIndex)
                : activeIndex <= 0
                  ? lastIndex
                  : activeIndex - 1;
            setActiveIndex(nextIndex);
            if (open)
              document
                .getElementById(optionId(choices[nextIndex].id))
                ?.scrollIntoView({ block: "nearest" });
          } else if (event.key === "Enter" && open && choices[activeIndex]) {
            event.preventDefault();
            choose(choices[activeIndex]);
          }
        }}
      />
      <input type="hidden" name={field.name} value={selectedId} />
      {open && (
        <div className="form-autocomplete-popover">
          <ul id={listId} role="listbox" aria-label={`${field.label} gợi ý`}>
            {choices.map((choice, index) => (
              <li
                key={choice.id}
                id={optionId(choice.id)}
                role="option"
                aria-selected={index === activeIndex}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(choice)}
              >
                <span>{choice.name}</span>
                {choice.code && <small>{choice.code}</small>}
              </li>
            ))}
          </ul>
          {choices.length === 0 && (
            <div
              className="form-autocomplete-status"
              role={current?.error ? "alert" : "status"}
            >
              {current?.error ??
                (current ? "Không tìm thấy công ty." : "Đang tìm công ty…")}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function RemoteSelect({ field }: { field: Field }) {
  const [search, setSearch] = useState(""),
    [selected, setSelected] = useState<{ id: string; name: string } | null>(
      field.selectedOption ?? null,
    );
  const data = useData(
    field.source +
      (field.source!.includes("?") ? "&" : "?") +
      "limit=20&q=" +
      encodeURIComponent(useDebounce(search)),
  );
  const options = (data.data?.items || []).map((r: any) => ({
    id: r.id,
    name: field.optionLabel ? field.optionLabel(r) : r.name,
  }));
  if (selected && !options.some((o: any) => o.id === selected.id))
    options.unshift(selected);
  return (
    <>
      <input
        type="search"
        aria-label={"Tìm " + field.label.toLowerCase()}
        placeholder="Nhập tên hoặc mã để tìm…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <select
        aria-label={field.label}
        name={field.name}
        required={field.required !== false}
        value={selected?.id || ""}
        onChange={(e) =>
          setSelected(options.find((o: any) => o.id === e.target.value) || null)
        }
      >
        <option value="">
          {data.loading ? "Đang tìm…" : "Chọn " + field.label.toLowerCase()}
        </option>
        {options.map((o: any) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
      {data.error && <small role="alert">{data.error}</small>}
    </>
  );
}
export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = dialog.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-head">
        <h2 id={titleId}>{title}</h2>
        <button className="icon-btn" aria-label="Đóng" onClick={onClose}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function dateForDisplay(value: string) {
  return value.split("-").reverse().join("/");
}

function dateFromDisplay(value: string) {
  const text = value.trim();
  const parts =
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text) ??
    /^(\d{2})(\d{2})(\d{4})$/.exec(text);
  const iso = parts
    ? `${parts[3]}-${parts[2].padStart(2, "0")}-${parts[1].padStart(2, "0")}`
    : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso.startsWith("0000")) return null;
  const parsed = new Date(iso);
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === iso
    ? iso
    : null;
}

function LocalizedDateInput({ field }: { field: Field }) {
  const [value, setValue] = useState(() => dateForDisplay(field.value ?? ""));
  const iso = dateFromDisplay(value);
  const validForPicker =
    iso && (!field.min || iso >= field.min) && (!field.max || iso <= field.max);
  return (
    <span className="localized-date">
      <input
        aria-label={field.label}
        name={field.name}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="DD/MM/YYYY"
        required={field.required !== false}
        readOnly={field.readOnly}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => {
          const iso = dateFromDisplay(value);
          if (iso) setValue(dateForDisplay(iso));
        }}
      />
      {!field.readOnly && (
        <span className="localized-date-picker">
          <CalendarDays size={17} aria-hidden="true" />
          <input
            type="date"
            aria-label={`Chọn ${field.label.toLowerCase()} trên lịch`}
            min={field.min}
            max={field.max}
            value={validForPicker ? iso : ""}
            onChange={(event) => setValue(dateForDisplay(event.target.value))}
          />
        </span>
      )}
    </span>
  );
}

export function FormModal({
  title,
  fields,
  onSubmit,
  onClose,
  children,
  submitLabel = "Lưu thay đổi",
}: {
  title: string;
  fields: Field[];
  onSubmit: (data: any) => Promise<void>;
  onClose: () => void;
  children?: ReactNode | ((selectValues: Record<string, string>) => ReactNode);
  submitLabel?: string;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [selectValues, setSelectValues] = useState<Record<string, string>>({});
  const activeFields = fields.filter(({ showWhen }) => {
    if (!showWhen) return true;
    const value =
      selectValues[showWhen.name] ??
      fields.find((field) => field.name === showWhen.name)?.value;
    return value === showWhen.value;
  });
  return (
    <Modal title={title} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          const f = new FormData(e.currentTarget),
            data: Record<string, any> = {};
          try {
            for (const field of activeFields) {
              const value = f.get(field.name);
              if (
                field.type === "localized-date" &&
                typeof value === "string" &&
                value.trim()
              ) {
                const iso = dateFromDisplay(value);
                if (!iso)
                  throw new Error(
                    `${field.label} phải là ngày hợp lệ theo định dạng DD/MM/YYYY.`,
                  );
                if (field.min && iso < field.min)
                  throw new Error(
                    `${field.label} phải từ ${dateForDisplay(field.min)} trở đi.`,
                  );
                if (field.max && iso > field.max)
                  throw new Error(
                    `${field.label} phải trước hoặc bằng ${dateForDisplay(field.max)}.`,
                  );
                data[field.name] = iso;
              } else {
                data[field.name] =
                  field.type === "checkbox"
                    ? value === "on"
                    : field.type === "multiselect"
                      ? f.getAll(field.name)
                      : field.type === "localized-date"
                        ? ""
                        : value;
              }
            }
            await onSubmit(data);
            onClose();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="form-grid">
          {activeFields.map((f) =>
            f.source && f.autocomplete ? (
              <RemoteAutocomplete key={f.name} field={f} />
            ) : (
              <label
                className={f.type === "textarea" ? "full" : ""}
                key={f.name}
              >
                {f.label}
                {f.required !== false && f.type !== "checkbox" && (
                  <span className="required" aria-hidden="true">
                    {" "}
                    *
                  </span>
                )}
                {f.source ? (
                  <RemoteSelect field={f} />
                ) : f.options ? (
                  <select
                    aria-label={f.label}
                    name={f.name}
                    multiple={f.type === "multiselect"}
                    required={f.required !== false}
                    disabled={f.readOnly}
                    defaultValue={
                      f.value ?? (f.type === "multiselect" ? [] : "")
                    }
                    onChange={(e) => {
                      const value = e.target.value;
                      setSelectValues((values) => ({
                        ...values,
                        [f.name]: value,
                      }));
                    }}
                  >
                    {f.type !== "multiselect" && !f.hidePlaceholder && (
                      <option value="">Chọn {f.label.toLowerCase()}</option>
                    )}
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : f.type === "localized-date" ? (
                  <LocalizedDateInput field={f} />
                ) : f.type === "textarea" ? (
                  <textarea
                    aria-label={f.label}
                    name={f.name}
                    rows={3}
                    required={f.required !== false}
                    readOnly={f.readOnly}
                    defaultValue={f.value}
                  />
                ) : (
                  <input
                    aria-label={f.label}
                    name={f.name}
                    type={f.type || "text"}
                    inputMode={f.inputMode}
                    required={f.required !== false && f.type !== "checkbox"}
                    readOnly={f.readOnly}
                    defaultValue={f.type !== "checkbox" ? f.value : undefined}
                    defaultChecked={
                      f.type === "checkbox" ? Boolean(f.value) : undefined
                    }
                    min={f.min ?? (f.type === "number" ? "0" : undefined)}
                    max={f.max}
                    step={f.type === "number" ? "1" : undefined}
                    autoComplete={
                      f.type === "password" ? "new-password" : "off"
                    }
                  />
                )}{" "}
                {f.hint && <small>{f.hint}</small>}
              </label>
            ),
          )}
        </div>
        {typeof children === "function" ? children(selectValues) : children}
        {error && <ErrorBox error={error} />}
        <div className="modal-foot">
          <button type="button" className="btn secondary" onClick={onClose}>
            Hủy
          </button>
          <button className="btn" disabled={busy}>
            {busy ? "Đang lưu…" : submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function Table({
  headers,
  children,
  scrollLabel,
}: {
  headers: string[];
  children: ReactNode;
  scrollLabel?: string;
}) {
  return (
    <div
      className="table-wrap"
      role={scrollLabel ? "region" : undefined}
      aria-label={scrollLabel}
      tabIndex={scrollLabel ? 0 : undefined}
    >
      <table>
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={h + i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
