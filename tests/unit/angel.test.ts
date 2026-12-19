import { describe, expect, test } from "vitest";
import {
  col, normalizePhone, parseRoster, parseSentDate, parseStoryNumber, planRoster, privateView, publicView, stripPrefix,
} from "@/lib/angel";
import { H, NOW, T0, mk, roster, row } from "./angel-fixtures";

test("parseStoryNumber", () => {
  expect(["037", " 37 ", "37번"].map(parseStoryNumber)).toEqual([37, 37, 37]);
  expect(["0", "abc", "", "-3", "3.5"].map(parseStoryNumber)).toEqual([null, null, null, null, null]);
});
test("parseStoryNumber 는 긴 입력도 바로 끝나고, 글자가 아니면 null", () => {
  const t = performance.now();
  expect(parseStoryNumber("1" + " ".repeat(100_000) + "x")).toBeNull();
  expect(parseStoryNumber(" ".repeat(100_000) + "37" + " ".repeat(100_000))).toBe(37);
  expect(performance.now() - t).toBeLessThan(50);
  for (const v of [37, null, undefined, ["37"], { toString: () => "37" }]) expect(parseStoryNumber(v)).toBeNull();
});
test("stripPrefix: 앞자리 뒤가 사연 번호", () => {
  const f = (v: string) => stripPrefix(v, "9686");
  expect(["96861", "9686100", " 968637번 "].map(f)).toEqual([1, 100, 37]);
  expect(["37", "9686", "96860", "968601", "1968637", "abc", "9686 37"].map(f)).toEqual([null, null, null, null, null, null, null]);
  expect(["37", "037", "abc"].map((v) => stripPrefix(v, ""))).toEqual(["37", "037", "abc"].map(parseStoryNumber));
  const t = performance.now();
  expect(stripPrefix("9686" + " ".repeat(100_000) + "x", "9686")).toBeNull();
  expect(performance.now() - t).toBeLessThan(50);
  expect(stripPrefix(9686 as unknown as string, "9686")).toBeNull();
});
test("normalizePhone 은 글자가 아니거나 30자가 넘으면 null", () => {
  for (const v of [1012345678, null, ["01012345678"]]) expect(normalizePhone(v)).toBeNull();
  expect(normalizePhone("010-1234-5678" + " ".repeat(100_000))).toBeNull();
});
test("normalizePhone", () => {
  for (const p of ["010-1234-5678", "010 1234 5678", "+82 10-1234-5678", "1012345678"]) expect(normalizePhone(p)).toBe("01012345678");
  expect(["02-123-4567", "0101234567", "", "010123456789"].map(normalizePhone)).toEqual([null, null, null, null]);
});
test("col 은 겹친 제목의 첫 칸", () => { expect(col(H, "받는사람")).toBe(1); expect(col(H, "없음")).toBe(-1); });
test("publicView 에는 이름·연락처·우편번호·주소가 없다", () => {
  const v = publicView(H, 37, row("37"));
  expect(v).toEqual({ number: 37, gender: "성별37", age: "나이37", story: "사연37", gift: "선물37", link: "링크37" });
  expect(JSON.stringify(v)).not.toMatch(/받는사람37|연락처37|우편번호37|주소37/);
});
test("privateView 는 첫 받는사람 칸과 주소를 준다", () => {
  expect(privateView(H, 37, row("37"))).toMatchObject({ recipient: "받는사람37", phone: "연락처37", zip: "우편번호37", address: "주소37" });
});
test("privateView 는 앞 0 이 빠진 10자리 연락처에 0 을 붙인다", () => {
  const at = col(H, "연락처");
  const cells = (v: string) => row("1").map((c, i) => (i === at ? v : c));
  expect(privateView(H, 1, cells("1012345678")).phone).toBe("01012345678");
  expect(privateView(H, 1, cells("0212345678")).phone).toBe("0212345678");
  expect(privateView(H, 1, cells("010-1234-5678")).phone).toBe("010-1234-5678");
});
test("parseRoster: 제목 줄 위의 줄과 번호 없는 줄을 건너뛴다", () => {
  const r = parseRoster([["2026 엔젤트리"], [], H, row("1"), row(""), row("2번"), ["합계"]]);
  expect(r.ok && r.roster.rows.map((x) => x.number)).toEqual([1, 2]);
  expect(r.ok && r.roster.rows[0].cells.length).toBe(H.length);
});
test("parseRoster 거절", () => {
  expect(parseRoster([])).toEqual({ ok: false, error: "'번호'와 '주소'가 있는 제목 줄을 찾지 못했습니다" });
  expect(parseRoster([H.filter((h) => h !== "사연"), ["1"]])).toEqual({ ok: false, error: "제목 줄에 '사연' 칸이 없습니다" });
  expect(parseRoster([H, row("37"), row("37")])).toEqual({ ok: false, error: "번호 37이(가) 두 번 나옵니다" });
  expect(parseRoster([H])).toEqual({ ok: false, error: "사연이 한 줄도 없습니다" });
});
describe("planRoster", () => {
  test("등록된 후원자는 유지하고 사연자 칸만 바꾼다", () => {
    const existing = [mk(1, row("1"), { sponsor_name: "가", sponsor_phone: "01000000001", registered_at: T0, registered_via: "본인" })];
    const p = planRoster(existing, roster([row("1", { 주소: "새주소", 후원자: "다른사람", 후원자연락처: "01099999999" })]), 2026, NOW);
    expect(p.changed).toBe(1);
    expect(p.sponsorFromFile).toEqual([]);
    expect(p.upserts[0]).toMatchObject({ sponsor_name: "가", sponsor_phone: "01000000001", registered_at: T0, registered_via: "본인" });
    expect(p.upserts[0].cells[col(H, "주소")]).toBe("새주소");
  });
  test("빈 번호에 파일의 후원자가 들어가고, 이상한 연락처는 그대로 둔다", () => {
    const p = planRoster([mk(1, row("1"))], roster([row("1", { 후원자: "쪽지", 후원자연락처: "모름", 발송날짜: "12/14" })]), 2026, NOW);
    expect(p.sponsorFromFile).toEqual([1]);
    expect(p.upserts[0]).toMatchObject({ sponsor_name: "쪽지", sponsor_phone: "모름", registered_via: "파일", sent_via: "파일" });
    expect(p.upserts[0].sent_at).toBe(new Date("2026-12-14T03:00:00.000Z").toISOString());
  });
  test("발송날짜만 있으면 무시하고 알린다", () => {
    const p = planRoster([], roster([row("1", { 후원자: "", 후원자연락처: "", 발송날짜: "12/14" })]), 2026, NOW);
    expect(p.added).toBe(1); expect(p.sentWithoutSponsor).toEqual([1]); expect(p.upserts[0].sent_at).toBeNull();
  });
  test("파일에 없는 번호는 missing 에만 들어가고 upserts 에는 없다", () => {
    const p = planRoster([mk(1, row("1")), mk(2, row("2"))], roster([row("1")]), 2026, NOW);
    expect(p.missing).toEqual([2]); expect(p.upserts.map((u) => u.number)).toEqual([1]);
  });
  test("같은 내용을 다시 올리면 바뀌는 것이 없다", () => {
    const p = planRoster([mk(1, row("1"))], roster([row("1")]), 2026, NOW);
    expect([p.added, p.changed, p.missing.length, p.sponsorFromFile.length]).toEqual([0, 0, 0, 0]);
  });
});
test("parseSentDate", () => {
  const iso = (s: string) => parseSentDate(s, 2026, NOW).toISOString();
  expect(["12/14", "12월 14일", "2026-12-14", "2026. 12. 14"].map(iso)).toEqual(Array(4).fill("2026-12-14T03:00:00.000Z"));
  expect(parseSentDate("보냄", 2026, NOW)).toEqual(NOW);
});
