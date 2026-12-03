import { CaseWorkPage } from "@/features/case-work";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CaseWorkPage id={id} />;
}
