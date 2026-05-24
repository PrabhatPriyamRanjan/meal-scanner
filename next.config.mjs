/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // @xenova/transformers ships with ONNX-loaded `.node` binaries and binary
    // model files — webpack can't parse those, so it MUST be left as a runtime
    // require (same reason as duckdb).
    serverComponentsExternalPackages: ["duckdb", "@google-cloud/vertexai", "@xenova/transformers", "onnxruntime-node"],
  },
  images: {
    remotePatterns: [{ protocol: "https", hostname: "**" }],
  },
};

export default nextConfig;
