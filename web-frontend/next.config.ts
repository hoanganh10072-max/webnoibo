import type { NextConfig } from "next";
const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  async rewrites() {
    if (process.env.NEXT_PUBLIC_KUN_NETLIFY_PREVIEW === "true") return [];
    const apiOrigin = process.env.API_INTERNAL_URL;
    if (process.env.NETLIFY === "true" && !apiOrigin?.startsWith("https://"))
      throw new Error(
        "Set API_INTERNAL_URL to the HTTPS address of the KUN GLOBAL API.",
      );
    return [
      {
        source: `${process.env.NEXT_PUBLIC_API_PREFIX || "/api"}/:path*`,
        destination: `${apiOrigin || "http://127.0.0.1:4000"}/api/:path*`,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};
export default config;
