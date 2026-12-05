/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The browser talks to NEXT_PUBLIC_API_URL directly (FastAPI on Render).
  // Locally you can also proxy /api/* to the Node backend so the same code runs
  // against either one: set NODE_BACKEND=http://localhost:8080
  async rewrites() {
    const backend = process.env.NODE_BACKEND;
    if (!backend) return [];
    return [{ source: "/api/:path*", destination: backend + "/api/:path*" },
            { source: "/health", destination: backend + "/health" }];
  },
};
module.exports = nextConfig;
