import ExcelJS from "exceljs";
import { expect, test } from "vitest";
import { col, parseRoster, planRoster, type ParsedRoster } from "@/lib/angel";
import { buildRosterWorkbook, readRosterFile } from "@/lib/angel-excel";
import { H, NOW, T0, mk, row } from "./angel-fixtures";

test("숫자·하이퍼링크 칸도 글자로 읽는다. 글자에 주소가 걸린 링크 칸은 주소를", async () => {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("s");
  ws.addRow(["번호", "연락처", "링크", "링크2", "메일"]);
  ws.addRow([1, 1012345678, { text: "상품", hyperlink: "https://example.com/a" },
    { text: "https://shown.example/b", hyperlink: "https://example.com/b" }, { text: "메일", hyperlink: "mailto:a@b.c" }]);
  const r = await readRosterFile(await wb.xlsx.writeBuffer() as ArrayBuffer);
  expect(r.ok && r.grid[1]).toEqual(["1", "1012345678", "https://example.com/a", "https://shown.example/b", "메일"]);
});
test("서식 있는 글(rich text) 칸은 이어 붙인 글자로 읽는다", async () => {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("s");
  const rich = { richText: [{ text: "선물" }, { font: { bold: true }, text: " 링크" }] };
  ws.addRow(["사연", "링크", "링크2"]);
  ws.addRow([rich, { text: rich, hyperlink: "https://example.com/c" }, { text: rich, hyperlink: "mailto:a@b.c" }] as unknown as ExcelJS.CellValue[]);
  const r = await readRosterFile(await wb.xlsx.writeBuffer() as ArrayBuffer);
  expect(r.ok && r.grid[1]).toEqual(["선물 링크", "https://example.com/c", "선물 링크"]);
});
test("5000줄이나 100칸이 넘는 시트는 거절한다", async () => {
  const TOO_BIG = { ok: false, error: "명단이 너무 큽니다. 사연이 있는 시트만 남기고 올려 주세요." };
  for (const [r, c] of [[5001, 1], [1, 101]]) {
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("s");
    ws.getCell(1, 1).value = "번호";
    ws.getCell(r, c).value = "x";
    expect(await readRosterFile(await wb.xlsx.writeBuffer() as ArrayBuffer)).toEqual(TOO_BIG);
  }
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("s");
  ws.getCell(5000, 100).value = "x";
  expect((await readRosterFile(await wb.xlsx.writeBuffer() as ArrayBuffer)).ok).toBe(true);
});
test("날짜 칸은 서울 날짜 YYYY-MM-DD 로 읽는다", async () => {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("s");
  ws.addRow(["발송날짜"]);
  ws.addRow([new Date("2026-12-14T00:00:00.000Z")]);
  const r = await readRosterFile(await wb.xlsx.writeBuffer() as ArrayBuffer);
  expect(r.ok && r.grid[1]).toEqual(["2026-12-14"]);
});
test("빈 시트는 오류가 아니라 빈 격자", async () => {
  const wb = new ExcelJS.Workbook(); wb.addWorksheet("s");
  expect(await readRosterFile(await wb.xlsx.writeBuffer() as ArrayBuffer)).toEqual({ ok: true, grid: [] });
});
test("엑셀이 아닌 파일은 안내 문구", async () => {
  expect(await readRosterFile(new TextEncoder().encode("번호,주소\n1,가").buffer as ArrayBuffer))
    .toEqual({ ok: false, error: "엑셀(.xlsx) 파일만 올릴 수 있습니다" });
});
test("내려받은 파일을 그대로 올리면 바뀌는 것이 없다", async () => {
  const stories = [mk(2, row("2")), mk(1, row("1"), { sponsor_name: "가", sponsor_phone: "01000000001", registered_at: T0, registered_via: "본인", sent_at: "2026-12-14T03:00:00.000Z", sent_via: "본인" })];
  const buf = await buildRosterWorkbook(H, stories);
  const read = await readRosterFile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  const parsed = read.ok && parseRoster(read.grid);
  expect(parsed && parsed.ok).toBe(true);
  const g = (read as { grid: string[][] }).grid;
  expect(g[1][0]).toBe("1");
  expect([g[1][col(H, "후원자")], g[1][col(H, "후원자연락처")], g[1][col(H, "발송날짜")]]).toEqual(["가", "010-0000-0001", "2026-12-14"]);
  const p = planRoster(stories, (parsed as { roster: ParsedRoster }).roster, 2026, NOW);
  expect([p.added, p.changed, p.missing.length, p.sponsorFromFile.length]).toEqual([0, 0, 0, 0]);
});
