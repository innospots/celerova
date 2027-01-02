import path from "node:path";

import type { NextConfig } from "next";

import { withShell } from "@pactor-app/shell/next";


const nextConfig: NextConfig = withShell({
  outputFileTracingRoot: path.resolve(import.meta.dirname, "../.."),
  turbopack: {
    root: path.resolve(import.meta.dirname, "../.."),
  },
  transpilePackages: [
    "task-app",
    "pactor-app",
    "@celerova/task-core",
    "@pactor-app/appearance",
    "@pactor-app/blocks",
    "@pactor-app/chat",
    "@pactor-app/core",
    "@pactor-app/expression",
    "@pactor-app/file-viewer",
    "@pactor-app/i18n",
    "@pactor-app/runtime",
    "@pactor-app/schema",
    "@pactor-app/shell",
    "@pactor-app/ui",
    "@pactor-pro/components",
    "@pactor-pro/blocks",
    "@pactor-pro/i18n",
    "@pactor-pro/license",
  ],
  async redirects() {
    return [
      { source: "/", destination: "/workspace", permanent: false },
    ];
  },
});

export default nextConfig;
