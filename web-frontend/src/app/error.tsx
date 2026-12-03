"use client";
import { ErrorBox } from "@/components/ui";
export default function Error({ reset }: { reset: () => void }) {
  return (
    <ErrorBox
      error="Không thể hiển thị trang. Vui lòng tải lại."
      retry={reset}
    />
  );
}
