// 서버 전용 내부 함수. "use server" 가 없어야 한다(있으면 누구나 부를 수 있는 주소가 된다).
import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_PER_DEVICE, RECHECK,  normalizePhone, parseRoster, parseStoryNumber, planRoster, privateView, publicView, stripPrefix, type PrivateStory, type PublicStory, type RosterPlan, type StoryRow } from "@/lib/angel";
import type { ActionResult } from "@/lib/types";

export type MyStory = PrivateStory & { sentAt: string | null };

const BAD_NUMBER = "후원번호를 확인해 주세요.";
const NOT_FOUND = "없는 후원번호입니다. 사연지의 번호를 다시 확인해 주세요.";
const MISMATCH = "번호와 전화번호를 다시 확인해 주세요.";
const HEADERS_CHANGED = "제목 줄(열 구성)이 처음 올린 명단과 다릅니다. 열을 그대로 두고 올려 주세요.";
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

interface Loaded { number: number; headers: string[]; row: { cells: string[]; sponsor_phone: string | null; registered_at: string | null; sent_at: string | null } | null }

async function load(sb: SupabaseClient, eventId: string, rawNumber: string): Promise<Loaded | string> {
  // 숫자가 아닌 입력만 BAD_NUMBER. 앞자리가 틀린 숫자는 없는 번호와 똑같이 (앞자리를 알려 주지 않는다)
  if (parseStoryNumber(rawNumber) === null) return BAD_NUMBER;
  const ev = await sb.from("angel_events").select("headers, number_prefix").eq("id", eventId).single();
  if (ev.error) throw ev.error;
  const headers = ev.data.headers as string[];
  const number = stripPrefix(rawNumber, ev.data.number_prefix as string);
  if (number === null) return { number: 0, headers, row: null };
  const st = await sb.from("angel_stories").select("cells, sponsor_phone, registered_at, sent_at")
    .eq("event_id", eventId).eq("number", number).maybeSingle();
  if (st.error) throw st.error;
  return { number, headers, row: st.data };
}

const mine = (l: Loaded, sentAt: string | null): MyStory => ({ ...privateView(l.headers, l.number, l.row!.cells), sentAt });

export async function lookupStoryIn(sb: SupabaseClient, eventId: string, rawNumber: string): Promise<ActionResult<{ story: PublicStory; taken: boolean }>> {
  const l = await load(sb, eventId, rawNumber);
  if (typeof l === "string") return fail(l);
  if (!l.row) return fail(NOT_FOUND);
  return { ok: true, data: { story: publicView(l.headers, l.number, l.row.cells), taken: l.row.registered_at !== null } };
}

/** expected: 확인 화면에 보인 사연 번호. repeat: 같은 전화번호로 이미 등록돼 있던 재등록 (기기 한도를 묻지 않고 횟수도 올리지 않는다). deviceCount: 이 기기의 등록 횟수 */
export async function registerSponsorIn(sb: SupabaseClient, eventId: string, rawNumber: string, expected: number, name: string, rawPhone: string, deviceCount = 0): Promise<ActionResult<{ story: MyStory; repeat: boolean }>> {
  const n = name.trim();
  if (!n || n.length > 40) return fail("이름을 입력해 주세요.");
  const phone = normalizePhone(rawPhone);
  if (!phone) return fail("휴대폰 번호를 확인해 주세요.");
  const l = await load(sb, eventId, rawNumber);
  if (typeof l === "string") return fail(l);
  if (!l.row) return fail(NOT_FOUND);
  // 확인 화면 뒤에 앞자리가 바뀌어 같은 입력이 다른 사연이 되는 일을 막는다
  if (l.number !== expected) return fail(RECHECK);
  const repeat = l.row.sponsor_phone === phone;
  if (!repeat && deviceCount >= MAX_PER_DEVICE) {
    return fail("이 휴대폰에서는 3건까지 등록할 수 있습니다. 더 맡으시려면 행정실로 알려주세요.");
  }
  const { data, error } = await sb.rpc("angel_register", { p_event: eventId, p_number: l.number, p_name: n, p_phone: phone });
  if (error) throw error;
  if (data === "not_found") return fail(NOT_FOUND);
  if (data === "taken") return fail("이미 후원자가 정해진 사연입니다. 사연지를 들고 계시다면 행정실로 알려주세요.");
  if (data === "limit") return fail("한 전화번호로는 3건까지 맡을 수 있습니다. 더 맡으시려면 행정실로 알려주세요.");
  return { ok: true, data: { story: mine(l, l.row.sent_at), repeat } };
}

/** 번호·전화번호가 맞을 때만 MyStory. 어떤 이유로 틀려도 같은 문구 */
async function owned(sb: SupabaseClient, eventId: string, rawNumber: string, rawPhone: string): Promise<Loaded | string> {
  const l = await load(sb, eventId, rawNumber);
  if (typeof l === "string") return l === BAD_NUMBER ? MISMATCH : l;
  const phone = normalizePhone(rawPhone);
  return l.row && phone && l.row.sponsor_phone === phone ? l : MISMATCH;
}

export async function findMyStoryIn(sb: SupabaseClient, eventId: string, rawNumber: string, rawPhone: string): Promise<ActionResult<MyStory>> {
  const l = await owned(sb, eventId, rawNumber, rawPhone);
  if (typeof l === "string") return fail(l);
  return { ok: true, data: mine(l, l.row!.sent_at) };
}

export async function markSentIn(sb: SupabaseClient, eventId: string, rawNumber: string, rawPhone: string): Promise<ActionResult<MyStory>> {
  const l = await owned(sb, eventId, rawNumber, rawPhone);
  if (typeof l === "string") return fail(l);
  let sentAt = l.row!.sent_at;
  if (!sentAt) {
    // 비어 있을 때만 기록 (동시에 눌러도 먼저 된 값이 남는다)
    const up = await sb.from("angel_stories").update({ sent_at: new Date().toISOString(), sent_via: "본인" })
      .eq("event_id", eventId).eq("number", l.number).is("sent_at", null).select("sent_at");
    if (up.error) throw up.error;
    sentAt = up.data[0]?.sent_at ?? (await load(sb, eventId, rawNumber).then((x) => (typeof x === "string" ? null : x.row?.sent_at ?? null)));
  }
  return { ok: true, data: mine(l, sentAt) };
}

// ---- 관리자용 (관리자 세션 클라이언트로 부른다) ----

export type RosterPreview = Omit<RosterPlan, "upserts">;

/** 웹의 모든 사연 줄. 한 번에 1000줄까지만 오므로 짧은 쪽이 나올 때까지 넘겨 읽는다 */
async function allStories(sb: SupabaseClient, eventId: string): Promise<StoryRow[]> {
  const out: StoryRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("angel_stories")
      .select("number, cells, sponsor_name, sponsor_phone, registered_at, registered_via, sent_at, sent_via, missing_from_file")
      .eq("event_id", eventId).order("number").range(from, from + 999);
    if (error) throw error;
    out.push(...(data as StoryRow[]));
    if (data.length < 1000) return out;
  }
}

/** 올린 줄 배열을 읽어 웹의 현재 상태와 비교한 계획 (쓰지 않는다) */
export async function planRosterIn(sb: SupabaseClient, eventId: string, year: number, grid: string[][], now: Date): Promise<ActionResult<RosterPlan & { headers: string[] }>> {
  const parsed = parseRoster(grid);
  if (!parsed.ok) return fail(parsed.error);
  const ev = await sb.from("angel_events").select("headers, wiped_at").eq("id", eventId).single();
  if (ev.error) throw ev.error;
  const existing = await allStories(sb, eventId);
  // 칸은 줄마다 배열이고 제목은 행사에 하나라, 열 구성이 바뀌면 남은 줄의 칸을 다른 제목으로 읽게 된다
  const stored = ((ev.data.headers ?? []) as string[]).map((h) => h.trim());
  const next = parsed.roster.headers;
  const sameHeaders = stored.length === next.length && stored.every((h, i) => h === next[i]);
  if (existing.length && !ev.data.wiped_at && !sameHeaders) return fail(HEADERS_CHANGED);
  const plan = planRoster(existing, parsed.roster, year, now);
  return { ok: true, data: { ...plan, headers: next } };
}

/** 계획을 쓴다. 읽은 뒤 웹에서 새로 등록된 후원자를 지우지 않도록, 사연 칸과 후원자 칸을 따로 쓴다 */
export async function writeRosterPlanIn(sb: SupabaseClient, eventId: string, headers: string[], plan: RosterPlan): Promise<void> {
  // 0) 제목 줄을 먼저 쓴다. 중간에 끊겨도 새로 쓴 칸이 옛 제목으로 읽히지 않게 (다시 올리기는 같은 제목만 받는다)
  const h = await sb.from("angel_events").update({ headers }).eq("id", eventId);
  if (h.error) throw h.error;
  // 1) 사연 칸만 올린다 (upsert 는 보낸 칸만 바꾸므로 후원자 칸은 그대로)
  const up = await sb.from("angel_stories").upsert(
    plan.upserts.map((u) => ({ event_id: eventId, number: u.number, cells: u.cells, missing_from_file: false })),
    { onConflict: "event_id,number" });
  if (up.error) throw up.error;
  // 2) 파일에서 온 후원자는 아직 비어 있는 줄에만 넣는다. 20건씩 동시에
  const byNo = new Map(plan.upserts.map((u) => [u.number, u]));
  for (let i = 0; i < plan.sponsorFromFile.length; i += 20) {
    const results = await Promise.all(plan.sponsorFromFile.slice(i, i + 20).map((number) => {
      const u = byNo.get(number)!;
      return sb.from("angel_stories").update({
        sponsor_name: u.sponsor_name, sponsor_phone: u.sponsor_phone, registered_at: u.registered_at, registered_via: u.registered_via,
        sent_at: u.sent_at, sent_via: u.sent_via,
      }).eq("event_id", eventId).eq("number", number).is("registered_at", null);
    }));
    const bad = results.find((r) => r.error);
    if (bad) throw bad.error;
  }
  if (plan.missing.length) {
    const m = await sb.from("angel_stories").update({ missing_from_file: true }).eq("event_id", eventId).in("number", plan.missing);
    if (m.error) throw m.error;
  }
  // 지운 행사는 다 쓴 뒤에야 지운 표시를 뗀다 (끊기면 다시 올릴 때 첫 올리기로 다룬다)
  const ev = await sb.from("angel_events").update({ wiped_at: null }).eq("id", eventId);
  if (ev.error) throw ev.error;
}

export async function applyRosterIn(sb: SupabaseClient, eventId: string, year: number, grid: string[][], now: Date): Promise<ActionResult<RosterPreview>> {
  const p = await planRosterIn(sb, eventId, year, grid, now);
  if (!p.ok) return p;
  await writeRosterPlanIn(sb, eventId, p.data.headers, p.data);
  const { added, changed, missing, sponsorFromFile, sentWithoutSponsor } = p.data;
  return { ok: true, data: { added, changed, missing, sponsorFromFile, sentWithoutSponsor } };
}

/** 사연 칸과 후원자 이름·전화를 지우고 행사를 닫는다 (등록·발송 시각은 남긴다) */
export async function wipeEventIn(sb: SupabaseClient, eventId: string): Promise<ActionResult> {
  const st = await sb.from("angel_stories").update({ cells: [], sponsor_name: null, sponsor_phone: null }).eq("event_id", eventId);
  if (st.error) throw st.error;
  const ev = await sb.from("angel_events").update({ headers: [], wiped_at: new Date().toISOString(), is_open: false }).eq("id", eventId);
  if (ev.error) throw ev.error;
  return { ok: true, data: undefined };
}

/** 관리자 발송 완료 처리(sent)는 등록되고 아직 안 보낸 줄에만, 되돌리기는 보낸 줄에만 */
export async function setSentIn(sb: SupabaseClient, storyId: string, sent: boolean): Promise<ActionResult> {
  const patch = sent ? { sent_at: new Date().toISOString(), sent_via: "관리자" } : { sent_at: null, sent_via: null };
  const q = sb.from("angel_stories").update(patch).eq("id", storyId);
  const { data, error } = sent
    ? await q.not("registered_at", "is", null).is("sent_at", null).select("id")
    : await q.not("sent_at", "is", null).select("id");
  if (error) throw error;
  if (data.length) return { ok: true, data: undefined };
  const exists = await sb.from("angel_stories").select("id").eq("id", storyId).maybeSingle();
  if (exists.error) throw exists.error;
  if (!exists.data) return fail("잘못된 요청입니다.");
  return fail(sent ? "등록되지 않았거나 이미 발송 완료된 사연입니다. 새로고침해 주세요." : "발송 완료된 사연이 아닙니다. 새로고침해 주세요.");
}
