import { WorkspacePage } from "@/features/workspace";
export default async function Page({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  return <WorkspacePage section={section} />;
}
