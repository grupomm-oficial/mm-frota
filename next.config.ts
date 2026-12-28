import path from "path";
import type { NextConfig } from "next";

const workspaceRoot = path.resolve(__dirname);

const nextConfig: NextConfig = {
  redirects() {
    return [{ source: "/dashboard", destination: "/rotas", permanent: false }];
  },
  outputFileTracingRoot: workspaceRoot,
  turbopack: {
    root: workspaceRoot,
  },
};

export default nextConfig;
