import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  // Recovery callbacks carry a single-use code. Never print it in development.
  logging: { incomingRequests: { ignore: [/\/auth\/callback/] } },
  cacheComponents: true,
  partialPrefetching: true,
  // Self-contained server output; the Dockerfile copies .next/standalone.
  output: "standalone",
  // AGENTS.md is maintained by hand; docs/AGENT_GUIDE.md covers the Next.js docs note.
  agentRules: false,
  redirects() {
    // Existing sample planner links used the root before it became the sign-in screen.
    return ["share", "next"].map(key => ({
      source: "/",
      has: [{ type: "query" as const, key }],
      destination: "/setup",
      permanent: false,
    }));
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
