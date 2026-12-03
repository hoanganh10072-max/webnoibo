"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Empty, ErrorBox, Loading, PageTitle } from "@/components/ui";
import { useData } from "@/hooks/use-data";
import { ApiError, day, send } from "@/lib/api";

type WorkItem = {
  service_id: string;
  service_name: string;
  due_at: string;
  selectable: boolean;
};
type Dossier = {
  code: string;
  type_name: string | null;
  company_name: string | null;
  due_at: string;
  submission_due_at: string | null;
  has_assignment: boolean;
  items: WorkItem[];
};

export function CaseWorkPage({ id }: { id: string }) {
  const router = useRouter();
  const { data, loading, error, reload } = useData<Dossier>(
    `/cases/${id}/work`,
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  if (loading) return <Loading />;
  if (error || !data)
    return <ErrorBox error={error || "Không tìm thấy hồ sơ"} retry={reload} />;
  const picked = data.items.filter(
    (item) => item.selectable && selected.includes(item.service_id),
  );
  const canClaim = data.items.some((item) => item.selectable);
  return (
    <>
      <Link className="back-link" href="/cases">
        <ArrowLeft size={17} /> Danh sách hồ sơ
      </Link>
      <PageTitle
        title={data.company_name || data.type_name || data.code}
        description={[
          data.code,
          data.company_name && data.type_name,
          `Hạn nộp hồ sơ ${day(data.submission_due_at ?? data.due_at)}`,
        ]
          .filter(Boolean)
          .join(" · ")}
        action={
          data.has_assignment && (
            <Link className="btn secondary" href={`/cases/${id}`}>
              Xem chi tiết hồ sơ
            </Link>
          )
        }
      />
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Đầu việc trong hồ sơ</h2>
            {canClaim && (
              <p>Tích các đầu việc bạn sẽ thực hiện, rồi chọn Nhận việc.</p>
            )}
          </div>
        </div>
        {data.items.length ? (
          <form
            className="case-work-form"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!picked.length || busy) return;
              setBusy(true);
              setFailure("");
              try {
                await send(`/cases/${id}/work/claim`, {
                  service_ids: picked.map((item) => item.service_id),
                });
                router.push(`/work-reports?case_id=${id}`);
              } catch (err) {
                setFailure((err as Error).message);
                if (err instanceof ApiError && err.status === 409) {
                  setSelected([]);
                  reload();
                }
                setBusy(false);
              }
            }}
          >
            {data.items.map((item) => (
              <div className="case-work-row" key={item.service_id}>
                {item.selectable ? (
                  <label className="intake-service-choice">
                    <input
                      type="checkbox"
                      name="work"
                      disabled={busy}
                      checked={selected.includes(item.service_id)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setSelected((current) =>
                          checked
                            ? [...current, item.service_id]
                            : current.filter((id) => id !== item.service_id),
                        );
                      }}
                    />
                    {item.service_name}
                  </label>
                ) : (
                  <strong>{item.service_name}</strong>
                )}
                <time className="case-work-deadline" dateTime={item.due_at}>
                  Hạn nộp {day(item.due_at)}
                </time>
              </div>
            ))}
            {failure && <ErrorBox error={failure} />}
            {canClaim && (
              <div className="case-work-submit">
                <button className="btn" disabled={!picked.length || busy}>
                  {busy
                    ? "Đang nhận việc…"
                    : picked.length
                      ? `Nhận ${picked.length} đầu việc`
                      : "Nhận việc"}
                </button>
              </div>
            )}
          </form>
        ) : (
          <Empty text="Hồ sơ đã hết đầu việc tự nhận" hint="" />
        )}
      </section>
    </>
  );
}
