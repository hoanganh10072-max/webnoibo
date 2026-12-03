import dotenv from "dotenv";
import { z } from "zod";
dotenv.config({ quiet: true });
export const env = z
  .object({
    DATABASE_URL: z.string().min(1),
    PORT: z.coerce.number().default(4000),
    APP_ORIGIN: z.string().url().default("http://localhost:3000"),
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    STORAGE_PATH: z.string().default("./storage"),
    DEMO_MODE: z.enum(["true", "false"]).default("false"),
    EMAIL_PASSWORD_RESET_DISABLED: z.enum(["true", "false"]).default("false"),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().default(587),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    SMTP_FROM: z.string().optional(),
  })
  .parse(process.env);
if (env.NODE_ENV === "production" && !env.APP_ORIGIN.startsWith("https://"))
  throw new Error("Production requires HTTPS APP_ORIGIN");
if (
  env.NODE_ENV === "production" &&
  env.EMAIL_PASSWORD_RESET_DISABLED !== "true" &&
  (!env.SMTP_HOST || !env.SMTP_FROM)
)
  throw new Error("Production requires password reset SMTP configuration");
if (env.NODE_ENV === "production" && env.DEMO_MODE === "true")
  throw new Error("Demo mode is disabled in production");
