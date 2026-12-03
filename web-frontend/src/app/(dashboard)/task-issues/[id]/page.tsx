import { TaskIssuePage } from "@/features/task-issues";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TaskIssuePage id={id} />;
}
