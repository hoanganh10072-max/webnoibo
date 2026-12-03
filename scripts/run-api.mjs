import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL("../web-backend/", import.meta.url)));
process.env.NODE_ENV = "development";
await import("../web-backend/dist/src/server.js");
