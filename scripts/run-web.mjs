process.env.HOSTNAME = "127.0.0.1";
process.env.PORT = "3000";
await import("../web-frontend/.next/standalone/web-frontend/server.js");
