import { CaseDetail } from "@/features/case-detail";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const [{ id }, { tab }] = await Promise.all([params, searchParams]);
  return <CaseDetail id={id} initialDocuments={tab === "documents"} />;
}
