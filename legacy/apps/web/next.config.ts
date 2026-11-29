import type { NextConfig } from "next";

const origin = process.env.OFFERTRUST_API_ORIGIN ?? "http://127.0.0.1:8000";
const config: NextConfig = {
  poweredByHeader: false,
  experimental: { proxyClientMaxBodySize: "17mb" },
  async rewrites() {
    return [{source: "/.well-known/:path*", destination: origin + "/.well-known/:path*"}, {source: "/api/:path*", destination: origin + "/:path*"}];
  },
};
export default config;
