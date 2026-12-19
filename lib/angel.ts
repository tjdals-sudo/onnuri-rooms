import { seoulToUtc } from "@/lib/time";

export const MAX_PER_PHONE = 3;
export const MAX_PER_DEVICE = 3;
export type Via = "본인" | "관리자" | "파일";

/** 공개 액션의 인자: 글자이고 max 자 이하인지 (요청 본문은 아무 값이나 될 수 있다) */
/** 확인 화면 뒤에 번호 앞자리가 바뀌어 같은 입력이 다른 사연이 될 때 */
export const RECHECK = "번호를 다시 확인해 주세요.";
export const PREFIX_LOCKED = "행사가 열려 있을 때는 번호 앞자리를 바꿀 수 없습니다. 닫은 뒤에 바꿔 주세요.";
export const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;

/** '037', ' 37 ', '37번' → 37. 1 이상의 정수가 아니면 null. 긴 입력에도 선형 시간 */
export function parseStoryNumber(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  let t = raw.trim();
  if (t.endsWith("번")) t = t.slice(0, -1).trimEnd();
  const n = /^\d+$/.test(t) ? Number(t) : 0;
  return n >= 1 && Number.isSafeInteger(n) ? n : null;
}

/** 번호 앞자리 + 사연 번호를 한 번호로 입력받은 것에서 사연 번호를 꺼낸다. 앞자리가 비면 parseStoryNumber 와 같다.
 *  앞자리가 없거나 뒤가 0 으로 시작하거나 1 미만이면 null (968601 은 1번이 아니다). 긴 입력에도 선형 시간 */
export function stripPrefix(raw: string, prefix: string): number | null {
  if (!prefix) return parseStoryNumber(raw);
  if (typeof raw !== "string") return null;
  let t = raw.trim();
  if (t.endsWith("번")) t = t.slice(0, -1).trimEnd();
  if (!/^\d+$/.test(t) || !t.startsWith(prefix)) return null;
  const rest = t.slice(prefix.length);
  return rest.startsWith("0") ? null : parseStoryNumber(rest);
}

/** 숫자만 남긴다. +82 10… 과 앞 0 이 빠진 10자리(10…)는 010… 으로. 010 11자리가 아니면 null */
export function normalizePhone(raw: unknown): string | null {
  if (!isText(raw, 30)) return null;
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("82") && d.length === 12) d = d.slice(2);
  if (/^10\d{8}$/.test(d)) d = "0" + d;
  return /^010\d{8}$/.test(d) ? d : null;
}

/** 저장된 01012345678 을 010-1234-5678 로. 그 꼴이 아니면(쪽지에서 옮긴 글자 등) 그대로 */
export function dashPhone(phone: string | null): string {
  return (phone ?? "").replace(/^(010)(\d{4})(\d{4})$/, "$1-$2-$3");
}

/** 같은 제목이 여럿이면 첫 칸. 없으면 -1. 제목은 앞뒤 공백을 떼고 비교 */
export function col(headers: string[], name: string): number {
  return headers.findIndex((h) => h.trim() === name);
}

export interface PublicStory { number: number; gender: string; age: string; story: string; gift: string; link: string }
export interface PrivateStory extends PublicStory { recipient: string; phone: string; zip: string; address: string }

const cell = (headers: string[], cells: string[], name: string) => cells[col(headers, name)] ?? "";

/** 후원자에게 먼저 보여 주는 칸만 */
export function publicView(headers: string[], number: number, cells: string[]): PublicStory {
  const c = (n: string) => cell(headers, cells, n);
  return { number, gender: c("성별"), age: c("나이"), story: c("사연"), gift: c("선물"), link: c("링크") };
}

/** 등록이 끝난 요청에만 쓰는 받는사람·연락처·주소 포함 */
export function privateView(headers: string[], number: number, cells: string[]): PrivateStory {
  const c = (n: string) => cell(headers, cells, n);
  // 연락처가 숫자 칸이면 앞 0 이 빠져 10… 10자리로 온다
  const phone = /^10\d{8}$/.test(c("연락처")) ? "0" + c("연락처") : c("연락처");
  return { ...publicView(headers, number, cells), recipient: c("받는사람"), phone, zip: c("우편번호"), address: c("주소") };
}

export interface ParsedRoster { headers: string[]; rows: { number: number; cells: string[] }[] }

/** 엑셀에서 읽은 격자에서 제목 줄을 찾아 사연 줄을 뽑는다 */
export function parseRoster(grid: string[][]): { ok: true; roster: ParsedRoster } | { ok: false; error: string } {
  const at = grid.findIndex((r) => col(r, "번호") >= 0 && col(r, "주소") >= 0);
  if (at < 0) return { ok: false, error: "'번호'와 '주소'가 있는 제목 줄을 찾지 못했습니다" };
  const headers = grid[at].map((h) => h.trim());
  for (const need of ["번호", "주소", "사연", "선물"]) {
    if (col(headers, need) < 0) return { ok: false, error: `제목 줄에 '${need}' 칸이 없습니다` };
  }
  const numCol = col(headers, "번호");
  const rows: ParsedRoster["rows"] = [];
  const seen = new Set<number>();
  for (const r of grid.slice(at + 1)) {
    const number = parseStoryNumber(r[numCol] ?? "");
    if (number === null) continue;
    if (seen.has(number)) return { ok: false, error: `번호 ${number}이(가) 두 번 나옵니다` };
    seen.add(number);
    rows.push({ number, cells: headers.map((_, i) => r[i] ?? "") });
  }
  if (!rows.length) return { ok: false, error: "사연이 한 줄도 없습니다" };
  return { ok: true, roster: { headers, rows } };
}

export interface StoryRow {
  number: number; cells: string[];
  sponsor_name: string | null; sponsor_phone: string | null;
  registered_at: string | null; registered_via: Via | null;
  sent_at: string | null; sent_via: Via | null;
  missing_from_file: boolean;
}
export interface RosterPlan {
  added: number;                // 새 번호
  changed: number;              // 사연자 쪽 칸이 달라진 번호 (후원자·후원자연락처·발송날짜 칸은 비교에서 뺀다)
  missing: number[];            // 웹에 있고 파일에 없는 번호
  sponsorFromFile: number[];    // 파일의 후원자가 들어가는 번호
  sentWithoutSponsor: number[]; // 발송날짜만 있고 후원자가 없어 무시한 번호
  upserts: StoryRow[];          // 파일에 있는 모든 번호의 최종 줄
}

const SPONSOR_SIDE = ["후원자", "후원자연락처", "발송날짜"];

/** 'M/D', 'M월 D일', 'YYYY-MM-DD', 'YYYY. M. D' 를 그 해의 서울 정오로. 못 읽으면 now */
export function parseSentDate(text: string, year: number, now: Date): Date {
  const t = text.trim();
  const m =
    /^(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})\.?$/.exec(t) ??
    /^()(\d{1,2})\s*[/.]\s*(\d{1,2})$/.exec(t) ??
    /^()(\d{1,2})\s*월\s*(\d{1,2})\s*일?$/.exec(t);
  if (!m) return now;
  const [y, mo, d] = [m[1] ? Number(m[1]) : year, Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return now;
  const key = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const out = seoulToUtc(key, "12:00");
  return Number.isNaN(out.getTime()) ? now : out;
}

/** 다시 올린 명단이 웹의 현재 상태에 어떻게 반영되는지 계산 */
export function planRoster(existing: StoryRow[], roster: ParsedRoster, year: number, now: Date): RosterPlan {
  const byNo = new Map(existing.map((e) => [e.number, e]));
  const { headers } = roster;
  const ignored = new Set(headers.flatMap((h, i) => (SPONSOR_SIDE.includes(h.trim()) ? [i] : [])));
  const same = (a: string[], b: string[]) =>
    headers.every((_, i) => ignored.has(i) || (a[i] ?? "") === (b[i] ?? ""));
  const plan: RosterPlan = { added: 0, changed: 0, missing: [], sponsorFromFile: [], sentWithoutSponsor: [], upserts: [] };
  const inFile = new Set<number>();

  for (const { number, cells } of roster.rows) {
    inFile.add(number);
    const ex = byNo.get(number);
    if (!ex) plan.added++;
    else if (!same(ex.cells, cells)) plan.changed++;

    let row: StoryRow = {
      number, cells, sponsor_name: null, sponsor_phone: null, registered_at: null, registered_via: null,
      sent_at: null, sent_via: null, missing_from_file: false,
    };
    if (ex?.registered_at) {
      // 웹에서 이미 등록된 번호: 후원자·발송 값은 그대로
      row = { ...row, sponsor_name: ex.sponsor_name, sponsor_phone: ex.sponsor_phone, registered_at: ex.registered_at,
        registered_via: ex.registered_via, sent_at: ex.sent_at, sent_via: ex.sent_via };
    } else {
      const name = cell(headers, cells, "후원자").trim();
      const phone = cell(headers, cells, "후원자연락처").trim();
      const sent = cell(headers, cells, "발송날짜").trim();
      if (name) {
        plan.sponsorFromFile.push(number);
        row.sponsor_name = name;
        row.sponsor_phone = phone ? normalizePhone(phone) ?? phone : null;
        row.registered_at = now.toISOString();
        row.registered_via = "파일";
        if (sent) { row.sent_at = parseSentDate(sent, year, now).toISOString(); row.sent_via = "파일"; }
      } else if (sent) plan.sentWithoutSponsor.push(number);
    }
    plan.upserts.push(row);
  }
  plan.missing = existing.filter((e) => !inFile.has(e.number)).map((e) => e.number);
  return plan;
}
