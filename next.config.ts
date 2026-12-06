import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page is per-user and reads live Firestore data, so plain dynamic rendering is simpler than Cache Components.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  serverExternalPackages: ["firebase-admin"],
};

export default nextConfig;
