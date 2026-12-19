import type { Metadata } from "next";
import AngelClient from "@/components/angel/AngelClient";
import { getServiceSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "엔젤트리 후원", robots: { index: false } };
// 행사가 열리고 닫히는 것을 매 요청마다 확인한다(정적 캐시 금지).
export const dynamic = "force-dynamic";

export default async function AngelPage() {
  const { data, error } = await getServiceSupabase().from("angel_events").select("id").eq("is_open", true).maybeSingle();
  if (error) throw error;
  return (
    <main className="mx-auto w-full max-w-md px-4 py-8 text-lg">
      {data ? <AngelClient /> : <p className="text-center text-xl font-semibold">지금은 엔젤트리 기간이 아닙니다.</p>}
    </main>
  );
}
