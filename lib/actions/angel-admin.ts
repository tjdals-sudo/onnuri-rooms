"use server";
import { revalidatePath } from "next/cache";
import { normalizePhone, PREFIX_LOCKED } from "@/lib/angel";
import { planRosterIn, applyRosterIn, setSentIn, wipeEventIn, type RosterPreview } from "@/lib/angel-server";
import { readRosterFile } from "@/lib/angel-excel";
import { getCurrentAdmin, getServerSupabase } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";

// "use server" 파일의 내보내기는 모두 누구나 부를 수 있는 주소다. 내보내는 함수는 반드시 guard 로 감싼다.
// 타입은 lib/angel-server.ts 에서 가져다 쓴다.
// Vercel 함수는 요청 본문 4.5MB 에서 끊으므로 그 아래로
const MAX_FILE = 4 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const BAD = "잘못된 요청입니다.";
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

type Sb = Awaited<ReturnType<typeof getServerSupabase>>;

/** 로그인 확인 → 실행 → 쓰기에 성공하면 관리자 화면 갱신. 예기치 못한 오류는 기록하고 안내 문구로 */
async function guard<T>(run: (sb: Sb) => Promise<ActionResult<T>>, write = true): Promise<ActionResult<T>> {
  const admin = await getCurrentAdmin();
  if (!admin) return fail("로그인이 필요합니다.");
  if (admin.mustChangePassword) return fail("비밀번호를 먼저 바꿔 주세요.");
  try {
    const r = await run(await getServerSupabase());
    if (r.ok && write) revalidatePath("/admin/angel");
    return r;
  } catch (e) {
    console.error(e);
    return fail("처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
}

export async function createEvent(year: number): Promise<ActionResult<{ id: string }>> {
  return guard(async (sb) => {
    if (!Number.isInteger(year) || year < 2020 || year > 2100) return fail("연도는 2020~2100 사이로 입력해 주세요.");
    const { data, error } = await sb.from("angel_events").insert({ year }).select("id").single();
    if (error?.code === "23505") return fail("이미 있는 연도입니다.");
    if (error) throw error;
    return { ok: true, data: { id: data.id } };
  });
}

export async function setEventOpen(eventId: string, open: boolean): Promise<ActionResult> {
  return guard(async (sb) => {
    if (!isId(eventId) || typeof open !== "boolean") return fail(BAD);
    if (open) {
      // 열린 행사는 하나뿐이라 다른 행사를 먼저 닫는다
      const c = await sb.from("angel_events").update({ is_open: false }).eq("is_open", true).neq("id", eventId);
      if (c.error) throw c.error;
    }
    const { error } = await sb.from("angel_events").update({ is_open: open }).eq("id", eventId);
    if (error) throw error;
    return { ok: true, data: undefined };
  });
}

export async function setEventPrefix(eventId: string, prefix: string): Promise<ActionResult> {
  return guard(async (sb) => {
    if (!isId(eventId)) return fail(BAD);
    if (typeof prefix !== "string" || !/^[0-9]{0,6}$/.test(prefix)) return fail("번호 앞자리는 숫자 6자리까지 넣을 수 있습니다.");
    const ev = await sb.from("angel_events").select("is_open").eq("id", eventId).maybeSingle();
    if (ev.error) throw ev.error;
    if (ev.data?.is_open) return fail(PREFIX_LOCKED);
    const { data, error } = await sb.from("angel_events").update({ number_prefix: prefix }).eq("id", eventId).select("id");
    if (error) throw error;
    return data.length ? { ok: true, data: undefined } : fail(BAD);
  });
}

export async function wipeEvent(eventId: string): Promise<ActionResult> {
  return guard(async (sb) => (isId(eventId) ? wipeEventIn(sb, eventId) : fail(BAD)));
}

/** 올린 파일을 읽어 줄 배열로, 행사 연도와 함께 돌려준다 */
async function readUpload(sb: Sb, eventId: string, form: FormData): Promise<ActionResult<{ year: number; grid: string[][] }>> {
  if (!isId(eventId)) return fail(BAD);
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("파일을 선택해 주세요.");
  if (file.size > MAX_FILE) return fail("파일이 너무 큽니다(4MB까지).");
  const ev = await sb.from("angel_events").select("year").eq("id", eventId).maybeSingle();
  if (ev.error) throw ev.error;
  if (!ev.data) return fail(BAD);
  const r = await readRosterFile(await file.arrayBuffer());
  return r.ok ? { ok: true, data: { year: ev.data.year as number, grid: r.grid } } : r;
}

export async function previewRoster(eventId: string, form: FormData): Promise<ActionResult<RosterPreview>> {
  return guard(async (sb) => {
    const u = await readUpload(sb, eventId, form);
    if (!u.ok) return u;
    const p = await planRosterIn(sb, eventId, u.data.year, u.data.grid, new Date());
    if (!p.ok) return p;
    const { added, changed, missing, sponsorFromFile, sentWithoutSponsor } = p.data;
    return { ok: true, data: { added, changed, missing, sponsorFromFile, sentWithoutSponsor } };
  }, false);
}

export async function applyRoster(eventId: string, form: FormData): Promise<ActionResult<RosterPreview>> {
  return guard(async (sb) => {
    const u = await readUpload(sb, eventId, form);
    return u.ok ? applyRosterIn(sb, eventId, u.data.year, u.data.grid, new Date()) : u;
  });
}

/** 사연 한 줄을 고친다. 줄이 없으면 BAD */
async function patchStory(sb: Sb, storyId: string, patch: Record<string, unknown>, onlyEmpty = false): Promise<ActionResult | null> {
  let q = sb.from("angel_stories").update(patch).eq("id", storyId);
  if (onlyEmpty) q = q.is("registered_at", null);
  const { data, error } = await q.select("id");
  if (error) throw error;
  return data.length ? { ok: true, data: undefined } : null;
}

export async function adminRegister(storyId: string, name: string, rawPhone: string): Promise<ActionResult> {
  return guard(async (sb) => {
    if (!isId(storyId)) return fail(BAD);
    if (typeof name !== "string") return fail("이름을 입력해 주세요.");
    if (typeof rawPhone !== "string") return fail("전화번호를 입력해 주세요.");
    const n = name.trim();
    const raw = rawPhone.trim();
    if (!n || n.length > 40) return fail("이름을 입력해 주세요.");
    if (!raw || raw.length > 40) return fail("전화번호를 입력해 주세요.");
    const patch = { sponsor_name: n, sponsor_phone: normalizePhone(raw) ?? raw, registered_at: new Date().toISOString(), registered_via: "관리자" };
    // 비어 있을 때만 쓴다 (동시에 등록해도 먼저 된 후원자가 남는다)
    const done = await patchStory(sb, storyId, patch, true);
    if (done) return done;
    const exists = await sb.from("angel_stories").select("id").eq("id", storyId).maybeSingle();
    if (exists.error) throw exists.error;
    return fail(exists.data ? "이미 후원자가 있는 사연입니다. 먼저 등록을 풀어 주세요." : BAD);
  });
}

export async function adminUnregister(storyId: string): Promise<ActionResult> {
  return guard(async (sb) => {
    if (!isId(storyId)) return fail(BAD);
    const nulls = { sponsor_name: null, sponsor_phone: null, registered_at: null, registered_via: null, sent_at: null, sent_via: null };
    return (await patchStory(sb, storyId, nulls)) ?? fail(BAD);
  });
}

export async function adminSetSent(storyId: string, sent: boolean): Promise<ActionResult> {
  return guard(async (sb) => {
    if (!isId(storyId) || typeof sent !== "boolean") return fail(BAD);
    return setSentIn(sb, storyId, sent);
  });
}
