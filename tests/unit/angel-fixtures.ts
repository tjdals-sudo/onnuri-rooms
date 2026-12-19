import type { ParsedRoster, StoryRow } from "@/lib/angel";

export const T0 = "2026-12-01T03:00:00.000Z";
export const NOW = new Date("2026-12-19T06:00:00.000Z");

export const H = ["번호","받는사람","받는사람","성별","나이","관계","연락처","우편번호","주소","사연","선물","링크","작성자","작성자 연락처","작성자 공동체","작성자 다락방","후원자","후원자연락처","발송날짜","비고"];
const BLANK = ["후원자", "후원자연락처", "발송날짜"];
// 번호 칸은 n, 후원자 쪽 세 칸은 빈 글자, 두 번째 받는사람 칸은 '둘째칸', 나머지는 '제목+n'
export const row = (n: string, over: Record<string, string> = {}) =>
  H.map((h, i) => (i === 0 ? n : over[h] ?? (BLANK.includes(h) ? "" : i === 2 ? "둘째칸" : `${h}${n}`)));

export const mk = (number: number, cells: string[], over: Partial<StoryRow> = {}): StoryRow => ({
  number, cells, sponsor_name: null, sponsor_phone: null, registered_at: null, registered_via: null,
  sent_at: null, sent_via: null, missing_from_file: false, ...over,
});
export const roster = (cellRows: string[][]): ParsedRoster => ({
  headers: H, rows: cellRows.map((cells) => ({ number: Number(cells[0]), cells })),
});
