import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  // Looks for changes itself. Not every place where this runs tells it of them.
  watchOptions: { pollIntervalMs: 1000 },
};

export default config;
