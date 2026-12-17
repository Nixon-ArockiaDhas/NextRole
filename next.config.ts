import type { NextConfig } from "next";

const config: NextConfig = {
  outputFileTracingExcludes: { "/*": ["./.local/**/*", "./node_modules/@node-llama-cpp/**/*"] },
  poweredByHeader: false,
  serverExternalPackages: ["pdf-parse", "linkedin-jobs-api", "mailparser", "node-llama-cpp", "natural"],
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "same-origin" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
};

export default config;
