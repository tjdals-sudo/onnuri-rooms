import { NextResponse, type NextRequest } from "next/server";
import { buildRosterWorkbook } from "@/lib/angel-excel";
import type { StoryRow } from "@/lib/angel";
import { getCurrentAdmin, getServerSupabase } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** GET /api/angel-export?event=<uuid> — 관리자만, 행사 명단 .xlsx */
export async function GET(req: NextRequest) {
  const admin = await getCurrentAdmin();
  if (!admin) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
  if (admin.mustChangePassword) return NextResponse.json({ error: "비밀번호를 먼저 바꿔 주세요" }, { status: 403 });

  const id = req.nextUrl.searchParams.get("event") ?? "";
  if (!UUID.test(id)) return NextResponse.json({ error: "event 는 행사 id" }, { status: 400 });

  const sb = await getServerSupabase();
  const ev = await sb.from("angel_events").select("year, headers").eq("id", id).maybeSingle();
  if (ev.error) { console.error(ev.error); return NextResponse.json({ error: "조회하지 못했습니다" }, { status: 500 }); }
  if (!ev.data) return NextResponse.json({ error: "없는 행사입니다" }, { status: 404 });

  // 한 번에 1000줄까지만 오므로 짧은 쪽이 나올 때까지 넘겨 읽는다
  const stories: StoryRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("angel_stories")
      .select("number, cells, sponsor_name, sponsor_phone, registered_at, registered_via, sent_at, sent_via, missing_from_file")
      .eq("event_id", id).order("number").range(from, from + 999);
    if (error) { console.error(error); return NextResponse.json({ error: "조회하지 못했습니다" }, { status: 500 }); }
    stories.push(...(data as StoryRow[]));
    if (data.length < 1000) break;
  }
  const buf = await buildRosterWorkbook(ev.data.headers as string[], stories);
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="angel-tree-${ev.data.year}.xlsx"`,
    },
  });
}
