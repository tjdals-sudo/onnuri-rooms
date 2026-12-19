import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 엔젤트리 명단 올리기: 파일 4MB + 멀티파트 여유분 (기본 1MB). Vercel 함수 본문 한도가 4.5MB
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
};

export default nextConfig;
