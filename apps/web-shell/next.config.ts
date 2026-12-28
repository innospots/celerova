import path from "node:path";

import type { NextConfig } from "next";

import { withShell } from "@pactor-app/shell/next";

const nextConfig: NextConfig = withShell({
  turbopack: {
    root: path.resolve(import.meta.dirname, "../../.."),
  },
  transpilePackages: [
    "task-app",
    "@pactor-pro/components",
    "@pactor-pro/blocks",
    "@pactor-pro/i18n",
    "@pactor-pro/license",
    "@pactor-app/chat",
    "@pactor-app/core",
  ],
  async redirects() {
    return [
      { source: "/", destination: "/tasks/board", permanent: false },
    ];
  },
});

export default nextConfig;
