import AngelManager, { type AngelEvent, type AdminStory } from "@/components/admin/AngelManager";
import { getServerSupabase } from "@/lib/supabase/server";

// 이 페이지의 서버 액션(명단 올리기) 제한 시간. Next 는 페이지 단위로 받는다
export const maxDuration = 60;

const COLS = "id, number, cells, sponsor_name, sponsor_phone, registered_at, registered_via, sent_at, sent_via, missing_from_file";

export default async function AngelPage({ searchParams }: { searchParams: Promise<{ event?: string | string[] }> }) {
  const { event } = await searchParams;
  const supabase = await getServerSupabase();
  const evRes = await supabase.from("angel_events").select("id, year, is_open, headers, wiped_at, number_prefix").order("year", { ascending: false });
  const events = (evRes.data ?? []) as AngelEvent[];
  const wanted = typeof event === "string" ? event : undefined;
  const current = events.find((e) => e.id === wanted) ?? events.find((e) => e.is_open) ?? events[0] ?? null;

  let error = evRes.error?.message ?? null;
  const stories: AdminStory[] = [];
  if (current) {
    // 한 번에 1000줄까지만 오므로 짧은 쪽이 나올 때까지 넘겨 읽는다
    for (let from = 0; ; from += 1000) {
      const { data, error: e } = await supabase.from("angel_stories").select(COLS).eq("event_id", current.id).order("number").range(from, from + 999);
      if (e) {
        error = e.message;
        break;
      }
      stories.push(...(data as AdminStory[]));
      if (data.length < 1000) break;
    }
  }

  return (
    <div>
      <h1 className="mb-1 text-2xl font-bold">엔젤트리</h1>
      {error && <p role="alert" className="card mb-3 bg-danger/10 p-3 text-danger">{error}</p>}
      <AngelManager events={events} current={current} stories={stories} />
    </div>
  );
}
