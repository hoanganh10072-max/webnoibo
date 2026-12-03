import Link from "next/link";
export default function Page() {
  return (
    <div className="empty">
      <h1>Không tìm thấy trang</h1>
      <Link className="btn" href="/dashboard">
        Về tổng quan
      </Link>
    </div>
  );
}
