"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { getPublicSupabase, getServerSupabase } from "@/lib/supabase/server";
import { syncAfterChange } from "@/lib/sheets";
import { fmtRange, toMonthKey } from "@/lib/time";
import { FLOOR_LABEL, type ActionResult, type ConflictInfo } from "@/lib/types";

export interface ReservationInput {
  room_id: string;
  title: string;
  department: string;
  contact_name: string;
  contact_phone: string;
  attendees: number | null;
  start_at: string; // ISO (UTC)
  end_at: string;
  memo: string;
}

export interface PreviewRow {
  seq: number;
  start_at: string;
  end_at: string;
  conflict_id: string | null;
  conflict_title: string | null;
  conflict_start: string | null;
  conflict_end: string | null;
  conflict_department: string | null;
}

function validate(input: ReservationInput): string | null {
  if (!input.room_id) return "장소를 선택해 주세요.";
  if (!input.title.trim()) return "행사명을 입력해 주세요.";
  const s = new Date(input.start_at);
  const e = new Date(input.end_at);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return "시작/종료 일시가 올바르지 않습니다.";
  if (e <= s) return "종료 시각은 시작 시각보다 뒤여야 합니다.";
  if (e.getTime() - s.getTime() > 7 * 24 * 3600 * 1000) return "한 예약은 7일을 넘길 수 없습니다.";
  if (input.attendees !== null && (input.attendees < 0 || !Number.isInteger(input.attendees))) return "예상 인원이 올바르지 않습니다.";
  return null;
}

/** 이 장소·시간과 겹치는 예약 전부 */
async function findConflictList(roomId: string, startIso: string, endIso: string, excludeId?: string): Promise<ConflictInfo[]> {
  const supabase = await getServerSupabase();
  const { data } = await supabase.rpc("find_conflicts", {
    p_room_id: roomId,
    p_start: startIso,
    p_end: endIso,
    p_exclude_id: excludeId ?? null,
  });
  return (data ?? []) as ConflictInfo[];
}

/** "○층 ○○홀은 ○시~○시에 '행사명'(부서)으로 이미 예약되어 있습니다" */
function conflictText(c: ConflictInfo): string {
  const who = c.department ? `${c.department}의 '${c.title}'` : `'${c.title}'`;
  return `${FLOOR_LABEL[c.floor]} ${c.room_name}은 ${fmtRange(c.start_at, c.end_at)}에 ${who}으로 이미 예약되어 있습니다.`;
}

/** 겹침 실패 결과 — 겹치는 예약 목록을 함께 돌려줘 화면에서 팝업으로 보여 준다 */
function conflictResult(conflicts: ConflictInfo[], fallback = "같은 장소에 시간이 겹치는 예약이 있습니다."): { ok: false; error: string; conflict: true; conflicts: ConflictInfo[] } {
  return { ok: false, conflict: true, conflicts, error: conflicts.length > 0 ? conflictText(conflicts[0]) : fallback };
}

/** 저장 전에 미리 겹침 확인 (폼에서 시간·장소를 바꿀 때마다 호출) */
export async function checkConflicts(roomIds: string[], startIso: string, endIso: string, excludeId?: string): Promise<ActionResult<ConflictInfo[]>> {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e <= s) return { ok: true, data: [] };
  const ids = Array.from(new Set(roomIds.filter(Boolean))).slice(0, 30);
  const lists = await Promise.all(ids.map((id) => findConflictList(id, startIso, endIso, excludeId)));
  return { ok: true, data: lists.flat() };
}

const DUPLICATE = "같은 장소·시간·부서로 이미 등록된 예약이 있습니다.";

/** 장소·시간·부서가 모두 같은 예약 (DB 고유 제약 reservations_no_duplicate) */
function isDuplicateError(error: { code?: string } | null): boolean {
  return error?.code === "23505";
}

function queueSync(months: string[]) {
  const uniq = Array.from(new Set(months));
  after(() => syncAfterChange(uniq));
  revalidatePath("/admin");
}

/** force 가 아니면 겹칠 때 등록하지 않고 겹치는 예약을 돌려준다 — 화면이 경고를 띄우고 '그래도 예약'이면 force 로 다시 부른다 */
export async function createReservation(input: ReservationInput, force = false): Promise<ActionResult<{ id: string }>> {
  const v = validate(input);
  if (v) return { ok: false, error: v };
  const supabase = await getServerSupabase();

  const pre = force ? [] : await findConflictList(input.room_id, input.start_at, input.end_at);
  if (pre.length > 0) return conflictResult(pre);

  const { data, error } = await supabase
    .from("reservations")
    .insert({ ...input, title: input.title.trim() })
    .select("id")
    .single();
  if (error) return { ok: false, error: isDuplicateError(error) ? DUPLICATE : error.message };
  queueSync([toMonthKey(input.start_at)]);
  return { ok: true, data: { id: data.id } };
}

export async function updateReservation(
  id: string,
  input: ReservationInput,
  scope: "one" | "following",
  force = false,
): Promise<ActionResult<{ count: number }>> {
  const v = validate(input);
  if (v) return { ok: false, error: v };
  const supabase = await getServerSupabase();

  const { data: before } = await supabase.from("reservations").select("start_at, recurrence_group_id").eq("id", id).maybeSingle();
  if (!before) return { ok: false, error: "예약을 찾을 수 없습니다." };

  if (scope === "following" && before.recurrence_group_id) {
    const { data, error } = await supabase.rpc("update_recurring_from", {
      p_id: id,
      p_title: input.title.trim(),
      p_department: input.department,
      p_contact_name: input.contact_name,
      p_contact_phone: input.contact_phone,
      p_attendees: input.attendees,
      p_memo: input.memo,
      p_start: input.start_at,
      p_end: input.end_at,
    });
    if (error) return { ok: false, error: isDuplicateError(error) ? `이후 회차 중 ${DUPLICATE}` : error.message };
    // 영향받는 월: 기준 회차부터 최대 2년 → 기준월 이후 모든 월 탭을 다시 쓰기엔 많으므로 실제 변경된 행의 월을 조회
    const { data: rows } = await supabase
      .from("reservations")
      .select("start_at")
      .eq("recurrence_group_id", before.recurrence_group_id)
      .gte("start_at", input.start_at < before.start_at ? input.start_at : before.start_at);
    queueSync([toMonthKey(before.start_at), toMonthKey(input.start_at), ...(rows ?? []).map((r) => toMonthKey(r.start_at))]);
    return { ok: true, data: { count: (data as number) ?? 0 } };
  }

  const pre = force ? [] : await findConflictList(input.room_id, input.start_at, input.end_at, id);
  if (pre.length > 0) return conflictResult(pre);

  const { error } = await supabase.from("reservations").update({ ...input, title: input.title.trim() }).eq("id", id);
  if (error) return { ok: false, error: isDuplicateError(error) ? DUPLICATE : error.message };
  queueSync([toMonthKey(before.start_at), toMonthKey(input.start_at)]);
  return { ok: true, data: { count: 1 } };
}

export async function deleteReservation(id: string, scope: "one" | "following"): Promise<ActionResult<{ count: number }>> {
  const supabase = await getServerSupabase();
  const { data: before } = await supabase.from("reservations").select("start_at, recurrence_group_id").eq("id", id).maybeSingle();
  if (!before) return { ok: false, error: "예약을 찾을 수 없습니다." };

  if (scope === "following" && before.recurrence_group_id) {
    const { data: rows } = await supabase
      .from("reservations")
      .select("start_at")
      .eq("recurrence_group_id", before.recurrence_group_id)
      .gte("start_at", before.start_at);
    const { data, error } = await supabase.rpc("delete_recurring_from", { p_id: id });
    if (error) return { ok: false, error: error.message };
    queueSync((rows ?? []).map((r) => toMonthKey(r.start_at)));
    return { ok: true, data: { count: (data as number) ?? 0 } };
  }

  const { error } = await supabase.from("reservations").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  queueSync([toMonthKey(before.start_at)]);
  return { ok: true, data: { count: 1 } };
}

/** 홈 화면 예약 팝업에서 취소. 관리자 화면이 아니므로 로그인 여부와 상관없이 그 자리에서 관리자 아이디·비밀번호를 확인한다 */
export async function cancelWithPassword(id: string, loginId: string, password: string): Promise<ActionResult> {
  const login = loginId.trim().toLowerCase();
  if (!/^admin[1-9][0-9]?$/.test(login) || !password) return { ok: false, error: "관리자 아이디와 비밀번호를 입력해 주세요." };
  const supabase = getPublicSupabase(); // 쿠키를 쓰지 않아 로그인 상태가 남지 않는다
  const { error: authErr } = await supabase.auth.signInWithPassword({ email: `${login}@${process.env.ADMIN_ID_DOMAIN || "onnuri-incheon.local"}`, password });
  if (authErr) return { ok: false, error: "아이디 또는 비밀번호가 올바르지 않습니다." };
  // RLS: 관리자 계정이어야 조회·삭제된다. 누가 지웠는지는 DB 변경 이력에 남는다
  const { data: deleted, error } = await supabase.from("reservations").delete().eq("id", id).select("start_at");
  if (error) return { ok: false, error: error.message };
  if (!deleted?.length) return { ok: false, error: "이미 취소된 예약이거나 관리자 계정이 아닙니다." };
  queueSync([toMonthKey(deleted[0].start_at)]);
  revalidatePath("/");
  return { ok: true, data: undefined };
}

/** 같은 장소·시간을 여러 장소에 한 번에 등록 (수련회·절기 행사 등). 겹치는 곳이 있으면 force 일 때만 등록한다 */
export async function createReservationsMulti(input: ReservationInput, roomIds: string[], force = false): Promise<ActionResult<{ created: number }>> {
  const ids = Array.from(new Set(roomIds.filter(Boolean)));
  if (ids.length === 0) return { ok: false, error: "장소를 선택해 주세요." };
  if (ids.length > 30) return { ok: false, error: "한 번에 30곳까지 등록할 수 있습니다." };
  for (const roomId of ids) {
    const v = validate({ ...input, room_id: roomId });
    if (v) return { ok: false, error: v };
  }
  const supabase = await getServerSupabase();

  const pre = force ? [] : (await Promise.all(ids.map((roomId) => findConflictList(roomId, input.start_at, input.end_at)))).flat();
  if (pre.length > 0) return conflictResult(pre);

  const { data, error } = await supabase
    .from("reservations")
    .insert(ids.map((roomId) => ({ ...input, room_id: roomId, title: input.title.trim() })))
    .select("id");
  if (error) return { ok: false, error: isDuplicateError(error) ? DUPLICATE : error.message };
  queueSync([toMonthKey(input.start_at)]);
  return { ok: true, data: { created: data?.length ?? 0 } };
}

/** 주어진 시간에 이미 예약이 있는 장소 id (빈 장소 추천용) */
export async function findBusyRoomIds(startIso: string, endIso: string, excludeId?: string): Promise<ActionResult<string[]>> {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e <= s) return { ok: false, error: "시간이 올바르지 않습니다." };
  const supabase = await getServerSupabase();
  let q = supabase.from("reservations").select("id, room_id").lt("start_at", e.toISOString()).gt("end_at", s.toISOString());
  if (excludeId) q = q.neq("id", excludeId);
  const { data, error } = await q;
  if (error) return { ok: false, error: error.message };
  return { ok: true, data: Array.from(new Set((data ?? []).map((r) => r.room_id as string))) };
}

const DAY_MS = 24 * 3600 * 1000; // 한국은 서머타임이 없어 하루 = 항상 24시간

/** 반복 회차(시작일로부터 며칠 뒤)마다 시작·종료 시각과, 겹치는 기존 예약 */
async function recurringRows(roomId: string, startIso: string, endIso: string, offsets: number[]): Promise<ActionResult<PreviewRow[]>> {
  const days = Array.from(new Set(offsets)).sort((a, b) => a - b);
  if (days.length < 1 || days.length > 104 || days.some((d) => !Number.isInteger(d) || d < 0 || d > 730))
    return { ok: false, error: "반복은 1~104회, 2년 이내로 정해 주세요." };
  const s = Date.parse(startIso);
  const e = Date.parse(endIso);
  if (!roomId || Number.isNaN(s) || Number.isNaN(e) || e <= s) return { ok: false, error: "장소와 시간을 확인해 주세요." };
  const supabase = await getServerSupabase();
  // shortcut: 한 번에 1000건까지만 읽는다. 그보다 많아 놓친 겹침은 등록할 때 DB 제약이 막는다
  const { data, error } = await supabase
    .from("reservations")
    .select("id, title, department, start_at, end_at")
    .eq("room_id", roomId)
    .lt("start_at", new Date(e + days[days.length - 1] * DAY_MS).toISOString())
    .gt("end_at", new Date(s + days[0] * DAY_MS).toISOString());
  if (error) return { ok: false, error: error.message };
  return {
    ok: true,
    data: days.map((d, seq) => {
      const st = s + d * DAY_MS;
      const en = e + d * DAY_MS;
      const c = (data ?? []).find((r) => Date.parse(r.start_at) < en && Date.parse(r.end_at) > st);
      return {
        seq,
        start_at: new Date(st).toISOString(),
        end_at: new Date(en).toISOString(),
        conflict_id: c?.id ?? null,
        conflict_title: c?.title ?? null,
        conflict_start: c?.start_at ?? null,
        conflict_end: c?.end_at ?? null,
        conflict_department: c?.department ?? null,
      };
    }),
  };
}

/** 반복 예약 충돌 미리보기 */
export async function previewRecurring(roomId: string, startIso: string, endIso: string, offsets: number[]): Promise<ActionResult<PreviewRow[]>> {
  return recurringRows(roomId, startIso, endIso, offsets);
}

/** 반복 예약 일괄 등록. 겹치는 회차는 빼고 등록한다 */
export async function createRecurring(
  input: ReservationInput,
  offsets: number[],
): Promise<ActionResult<{ created: number; skipped: number[]; groupId: string }>> {
  const v = validate(input);
  if (v) return { ok: false, error: v };
  const rows = await recurringRows(input.room_id, input.start_at, input.end_at, offsets);
  if (!rows.ok) return rows;
  const free = rows.data.filter((r) => !r.conflict_id);
  if (free.length === 0) return { ok: false, error: "모든 날짜가 다른 예약과 겹쳐서 등록할 수 없습니다." };
  const supabase = await getServerSupabase();
  const groupId = crypto.randomUUID();
  const { data, error } = await supabase
    .from("reservations")
    .insert(free.map((r) => ({ ...input, title: input.title.trim(), start_at: r.start_at, end_at: r.end_at, recurrence_group_id: groupId })))
    .select("id");
  if (error) return { ok: false, error: isDuplicateError(error) ? DUPLICATE : error.message };
  queueSync(free.map((r) => toMonthKey(r.start_at)));
  return { ok: true, data: { created: data?.length ?? 0, skipped: rows.data.filter((r) => r.conflict_id).map((r) => r.seq), groupId } };
}
