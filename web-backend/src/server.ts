import { app } from "./app.js";
import { env } from "./config/env.js";
import { pool } from "./infrastructure/database.js";
import { deadlineNotifications } from "./jobs/deadlines.js";
const server = app.listen(
  env.PORT,
  env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1",
  () => console.log(`KUN API http://127.0.0.1:${env.PORT}`),
);
const job = setInterval(
  () =>
    deadlineNotifications().catch(() => console.error("Deadline job failed")),
  60 * 60 * 1000,
);
job.unref();
void deadlineNotifications().catch(() =>
  console.error("Deadline startup check failed"),
);
const stop = () => {
  clearInterval(job);
  server.close(() => {
    void pool.end().then(() => process.exit(0));
  });
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
