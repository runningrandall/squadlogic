import type { NextConfig } from "next";

const PUBLIC_SENSITIVE_HEADERS = [
  { key: "Cache-Control", value: "no-store" },
  { key: "Referrer-Policy", value: "no-referrer" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingIncludes: {
    "/**": [
      "./node_modules/styled-jsx/**",
      "./node_modules/@swc/helpers/**",
      "./node_modules/@next/**",
      "./node_modules/caniuse-lite/**",
      "./node_modules/postcss/**",
    ],
  },
  async headers() {
    return [
      {
        source: "/connect/strava",
        headers: PUBLIC_SENSITIVE_HEADERS,
      },
      {
        source: "/goals/intake",
        headers: PUBLIC_SENSITIVE_HEADERS,
      },
    ];
  },
};

export default nextConfig;
