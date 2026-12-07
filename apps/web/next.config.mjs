/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000",
    // Explicit application mode, mirroring the API's `APP_MODE`. Next.js inlines
    // `NEXT_PUBLIC_*` at build time, so this drives the demo-only UI (banner,
    // demo personas, disabled uploads, demo payment notice). A missing value
    // resolves to `standard` — Presentation Mode is never enabled implicitly.
    NEXT_PUBLIC_APP_MODE: process.env.NEXT_PUBLIC_APP_MODE ?? "standard",
  },
};

export default nextConfig;
