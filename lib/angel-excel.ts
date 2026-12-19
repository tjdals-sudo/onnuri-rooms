import ExcelJS from "exceljs";
import { toDateKey } from "@/lib/time";
import { col, dashPhone, type StoryRow } from "@/lib/angel";

const MAX_ROWS = 5000;
const MAX_COLS = 100;
const HTTP = /^https?:\/\//i;

/** 서식 있는 글(rich text)은 조각을 이어 붙인 글자로 */
const plain = (v: unknown): string =>
  v && typeof v === "object" && "richText" in v ? (v as ExcelJS.CellRichTextValue).richText.map((r) => r.text).join("") : String(v ?? "");

/** 칸 하나를 글자로. 날짜는 서울 날짜, 글자에 http(s) 주소가 걸린 링크 칸은 그 주소 */
function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value;
  // 날짜 칸의 cell.text 는 영문 긴 날짜라 서울 날짜로 따로 쓴다
  if (v instanceof Date) return toDateKey(v);
  if (v && typeof v === "object" && "hyperlink" in v) {
    const text = plain(v.text);
    return HTTP.test(v.hyperlink ?? "") && !HTTP.test(text.trim()) ? v.hyperlink : text;
  }
  if (v && typeof v === "object" && "richText" in v) return plain(v);
  return String(cell.text ?? "");
}

/** 첫 시트를 글자 줄 배열로. 엑셀로 열 수 없으면 안내 문구. 빈 통합 문서는 빈 격자 */
export async function readRosterFile(
  buf: ArrayBuffer,
): Promise<{ ok: true; grid: string[][] } | { ok: false; error: string }> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf);
  } catch {
    return { ok: false, error: "엑셀(.xlsx) 파일만 올릴 수 있습니다" };
  }
  const ws = wb.worksheets[0];
  // 서식만 있는 맨 아래·맨 오른쪽 칸까지 돌지 않도록 먼저 크기를 본다
  if (ws && (ws.rowCount > MAX_ROWS || ws.columnCount > MAX_COLS)) {
    return { ok: false, error: "명단이 너무 큽니다. 사연이 있는 시트만 남기고 올려 주세요." };
  }
  const grid: string[][] = [];
  ws?.eachRow({ includeEmpty: true }, (r, n) => {
    const cells: string[] = [];
    for (let c = 1; c <= r.cellCount; c++) cells.push(cellText(r.getCell(c)));
    grid[n - 1] = cells;
  });
  return { ok: true, grid: Array.from(grid, (r) => r ?? []) };
}

/** 제목 줄 + 번호 순 줄. 후원자·후원자연락처·발송날짜 칸은 웹의 값으로 채운다 */
export async function buildRosterWorkbook(headers: string[], stories: StoryRow[]): Promise<Buffer> {
  const [iName, iPhone, iSent] = ["후원자", "후원자연락처", "발송날짜"].map((n) => col(headers, n));
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("엔젤트리");
  ws.addRow(headers);
  for (const s of [...stories].sort((a, b) => a.number - b.number)) {
    const cells = headers.map((_, i) => String(s.cells[i] ?? ""));
    if (iName >= 0) cells[iName] = s.sponsor_name ?? "";
    if (iPhone >= 0) cells[iPhone] = dashPhone(s.sponsor_phone);
    if (iSent >= 0) cells[iSent] = s.sent_at ? toDateKey(s.sent_at) : "";
    ws.addRow(cells);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
