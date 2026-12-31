import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
export const metadata: Metadata = {
  title: "KUN GLOBAL | ERP & CRM",
  description:
    "Không gian quản lý khách hàng, hồ sơ, công việc và tài chính KUN GLOBAL",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
