import path from "path";
import type { NextConfig } from "next";

const workspaceRoot = path.resolve(__dirname);

const nextConfig: NextConfig = {
  ...(process.env.NEXT_PUBLIC_MM_FROTA_READ_ONLY === "1" && process.env.NODE_ENV === "development" ? { distDir: ".next-readonly" } : {}),
  redirects() {
    return [{ source: "/dashboard", destination: "/rotas", permanent: false }];
  },
  outputFileTracingRoot: workspaceRoot,
  turbopack: {
    root: workspaceRoot,
  },
};

export default nextConfig;
