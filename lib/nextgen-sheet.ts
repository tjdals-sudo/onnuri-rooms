/**
 * 차세대 일요주일 장소예약 구글 시트 → 예약 반영.
 * 시트가 원본이다: 새로 생긴 칸은 예약으로 넣고, 시트에서 없어지거나 바뀐 칸의 예약은 지운다.
 * 시트는 '링크가 있는 모든 사용자 보기'여야 읽을 수 있다. 손으로 등록한 예약은 건드리지 않는다.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { syncAfterChange } from "@/lib/sheets";
import { seoulToUtc, todayKey, toMonthKey } from "@/lib/time";

// 해가 바뀌어 새 파일이 생기면 이 ID 를 바꾼다
const SHEET_ID = "183MalJksIyle1iPNTl9l09_7u_-LzsJldEHMRULV2Xc";
const TIME_RANGE = /(\d{1,2}:\d{2})\s*[~-]\s*(\d{1,2}:\d{2})/;

export interface SheetEntry {
  dateKey: string;
  /** 열 제목의 장소 이름 (예: '오병이어#1-2') */
  roomLabel: string;
  start: string;
  end: string;
  team: string;
}

export interface NextgenSyncResult {
  added: number;
  removed: number;
  /** 같은 장소·시간·부서 예약이 이미 있어 넣지 않은 칸 */
  duplicates: number;
  warnings: string[];
}

/** 따옴표 안의 줄바꿈·쉼표를 지키는 CSV 읽기 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const row = rows[rows.length - 1];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') row[row.length - 1] += text[++i];
      else if (ch === '"') quoted = false;
      else row[row.length - 1] += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") row.push("");
    else if (ch === "\n") rows.push([""]);
    else if (ch !== "\r") row[row.length - 1] += ch;
  }
  return rows;
}

const pad = (t: string) => t.padStart(5, "0");

/** 탭 첫 줄 제목의 연도 ('2026 차세대 …'). 제목이 빈 탭도 있다 */
export function tabYear(rows: string[][]): string | undefined {
  return rows[0]?.join(" ").match(/\d{4}/)?.[0];
}

/**
 * 탭 하나 읽기. 열 제목(첫 줄 장소 이름 + 시간)과 'M/D' 로 시작하는 줄의 팀 이름을 뽑는다.
 * 칸에 시간이 적혀 있으면 그 시간을 쓴다. 팀 이름이 없거나, 열 제목에도 칸에도 시간이 없으면 건너뛰고 알린다
 */
export function parseNextgenTab(rows: string[][], year: string): { entries: SheetEntry[]; warnings: string[] } {
  const headerAt = rows.findIndex((r) => r.some((c) => TIME_RANGE.test(c)));
  if (headerAt < 0) throw new Error("시트 모양이 달라서 읽지 못했습니다 ('장소 + 시간' 열 제목이 없음).");
  const cols = rows[headerAt].map((c, i) => {
    const t = c.match(TIME_RANGE);
    // 장소 열 = 제목에 시간이 있거나 두 줄 이상 ('401~402호 / ※ 사용시간 아래 표기'). '비고' 같은 한 줄 열은 아니다
    if (i === 0 || (!t && !c.trim().includes("\n"))) return null;
    return { roomLabel: c.replace(TIME_RANGE, "").trim().split("\n")[0].trim(), start: t ? pad(t[1]) : null, end: t ? pad(t[2]) : null };
  });
  const entries: SheetEntry[] = [];
  const warnings: string[] = [];
  for (const row of rows.slice(headerAt + 1)) {
    const md = row[0]?.trim().match(/^(\d{1,2})\/(\d{1,2})$/);
    if (!md) continue;
    const dateKey = `${year}-${md[1].padStart(2, "0")}-${md[2].padStart(2, "0")}`;
    row.forEach((cell, i) => {
      const col = cols[i];
      const text = cell.trim();
      if (!col || !text) return;
      const t = text.match(TIME_RANGE);
      const team = text.replace(TIME_RANGE, "").replace(/\s+/g, " ").trim();
      const start = t ? pad(t[1]) : col.start;
      const end = t ? pad(t[2]) : col.end;
      if (!team) return void warnings.push(`${dateKey} ${col.roomLabel}: 팀 이름 없이 '${text}'만 적혀 있어 건너뜀`);
      if (!start || !end) return void warnings.push(`${dateKey} ${col.roomLabel}: '${team}'에 시간이 없어 건너뜀`);
      entries.push({ dateKey, roomLabel: col.roomLabel, start, end, team });
    });
  }
  return { entries, warnings };
}

/** 글자·숫자만 남겨 비교 ('401~402호' = '401·402호') */
const norm = (s: string) => s.replace(/[^0-9a-zA-Z가-힣]/g, "");

/** 열 제목 → 장소. '오병이어#1-2' 처럼 번호를 묶어 쓴 열은 그 이름으로 시작하는 장소 전부 */
export function matchRooms<R extends { name: string }>(label: string, rooms: R[]): R[] {
  const exact = rooms.filter((r) => norm(r.name) === norm(label));
  if (exact.length > 0) return exact;
  const stem = label.match(/^[가-힣]+/)?.[0];
  return stem && /\d/.test(label) ? rooms.filter((r) => r.name.startsWith(stem)) : [];
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`차세대 시트를 읽지 못했습니다 (${res.status}). 시트 공유가 '링크가 있는 모든 사용자'인지 확인해 주세요.`);
  return res.text();
}

/** 'M-N월' 탭을 모두 읽는다. 하나라도 못 읽으면 예약을 잘못 지우지 않도록 전체를 멈춘다 */
async function readSheet(): Promise<{ entries: SheetEntry[]; warnings: string[] }> {
  const base = `https://docs.google.com/spreadsheets/d/${SHEET_ID}`;
  const html = await fetchText(`${base}/htmlview`);
  const gids = [...html.matchAll(/name: "(\d{1,2}-\d{1,2}월)"[^}]*?gid: "(\d+)"/g)].map((m) => m[2]);
  if (gids.length === 0) throw new Error("차세대 시트에서 'M-N월' 탭을 찾지 못했습니다. 시트 공유 설정을 확인해 주세요.");
  const csvs = await Promise.all(gids.map(async (gid) => parseCsv(await fetchText(`${base}/export?format=csv&gid=${gid}`))));
  // 제목에 연도가 없는 탭은 같은 파일의 다른 탭 연도를 따른다
  const fileYear = csvs.map(tabYear).find(Boolean) ?? todayKey().slice(0, 4);
  const tabs = csvs.map((rows) => parseNextgenTab(rows, tabYear(rows) ?? fileYear));
  return { entries: tabs.flatMap((t) => t.entries), warnings: tabs.flatMap((t) => t.warnings) };
}

/** sb 는 service role 클라이언트 (sheet_imports 는 서버만 쓴다). 오늘 이후 날짜만 다룬다 */
export async function syncNextgenSheet(sb: SupabaseClient): Promise<NextgenSyncResult> {
  const sheet = await readSheet();
  const today = todayKey();
  // 알림은 날짜(YYYY-MM-DD)로 시작한다. 지난 날짜는 이제 고칠 수 없으니 뺀다
  const warnings = sheet.warnings.filter((w) => w.slice(0, 10) >= today);
  const { data: rooms, error: roomErr } = await sb.from("rooms").select("id, name").eq("is_active", true);
  if (roomErr) throw new Error(roomErr.message);

  const wanted = new Map<string, { room_id: string; team: string; start_at: string; end_at: string }>();
  const unknown = new Set<string>();
  for (const e of sheet.entries) {
    if (e.dateKey < today) continue;
    const matched = matchRooms(e.roomLabel, rooms ?? []);
    if (matched.length === 0) unknown.add(e.roomLabel);
    for (const room of matched) {
      wanted.set(`${e.dateKey}|${room.id}|${e.start}-${e.end}|${e.team}`, {
        room_id: room.id,
        team: e.team,
        start_at: seoulToUtc(e.dateKey, e.start).toISOString(),
        end_at: seoulToUtc(e.dateKey, e.end).toISOString(),
      });
    }
  }
  for (const label of unknown) warnings.push(`'${label}' 열은 웹에 같은 이름의 장소가 없어 건너뜀`);

  const { data: imported, error: impErr } = await sb.from("sheet_imports").select("key, reservation_id").gte("key", today);
  if (impErr) throw new Error(impErr.message);
  const known = new Set((imported ?? []).map((i) => i.key as string));
  const months = new Set<string>();
  let added = 0;
  let removed = 0;
  let duplicates = 0;

  // 시트에서 없어지거나 바뀐 칸
  for (const imp of imported ?? []) {
    if (wanted.has(imp.key)) continue;
    if (imp.reservation_id) {
      const { error } = await sb.from("reservations").delete().eq("id", imp.reservation_id);
      if (error) throw new Error(error.message);
      removed += 1;
    }
    await sb.from("sheet_imports").delete().eq("key", imp.key);
    months.add(imp.key.slice(0, 7));
  }

  // 새로 생긴 칸
  for (const [key, w] of wanted) {
    if (known.has(key)) continue;
    const { data, error } = await sb
      .from("reservations")
      .insert({ room_id: w.room_id, title: w.team, department: w.team, start_at: w.start_at, end_at: w.end_at, memo: "차세대 시트에서 자동 등록" })
      .select("id")
      .single();
    if (error && error.code !== "23505") throw new Error(error.message);
    if (error) duplicates += 1;
    else added += 1;
    await sb.from("sheet_imports").insert({ key, reservation_id: data?.id ?? null });
    months.add(toMonthKey(w.start_at));
  }

  if (months.size > 0) await syncAfterChange([...months]);
  return { added, removed, duplicates, warnings };
}
