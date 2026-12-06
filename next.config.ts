import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets the Playwright server run beside `npm run dev` without sharing a build directory.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Every page is per-user and reads live Firestore data, so plain dynamic rendering is simpler than Cache Components.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  devIndicators: false,
  serverExternalPackages: ["firebase-admin"],
};

export default nextConfig;
