import { TaskIssuesPage } from "@/features/task-issues";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ task_id?: string | string[] }>;
}) {
  const { task_id } = await searchParams;
  return (
    <TaskIssuesPage
      taskId={typeof task_id === "string" ? task_id : undefined}
    />
  );
}
