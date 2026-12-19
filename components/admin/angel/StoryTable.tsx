"use client";
import { formatInTimeZone } from "date-fns-tz";
import { dashPhone } from "@/lib/angel";
import { TZ } from "@/lib/time";
import { STATUS_LABEL, statusOf, type AdminStory, type Status } from "./shared";

const DOT: Record<Status, string> = { none: "bg-muted", registered: "bg-accent", sent: "bg-ok" };
// 고정 열과 겹쳐서 뺀다
const COVERED = new Set(["후원자", "후원자연락처", "발송날짜"]);
const when = (iso: string) => formatInTimeZone(new Date(iso), TZ, "M/d HH:mm");

export default function StoryTable({
  headers, rows, disabled, actions, onRegister, onUnregister, onSent,
}: {
  headers: string[];
  rows: AdminStory[];
  disabled: boolean;
  /** 개인정보를 지운 행사는 새 명단을 올릴 때까지 줄 버튼을 내놓지 않는다 */
  actions: boolean;
  onRegister: (s: AdminStory) => void;
  onUnregister: (s: AdminStory) => void;
  onSent: (s: AdminStory, sent: boolean) => void;
}) {
  const extra = headers.map((h, i) => ({ h, i })).filter(({ h }) => !COVERED.has(h.trim()));
  // 제목 줄과 번호 열은 고정. 번호 열 배경은 가로로 밀 때 뒤 칸을 가리기 위해 칠한다
  const th = "sticky top-0 z-10 whitespace-nowrap";
  const stickyNo = "sticky left-0 bg-surface! text-foreground!";
  return (
    <div className="card scrollbar-visible max-h-[75vh] overflow-auto">
      <table className="table text-sm">
        <thead>
          <tr>
            <th scope="col" className={`${th} left-0 z-20`}>번호</th>
            {["상태", "후원자", "후원자 연락처", "등록", "발송", "처리"].map((c) => <th key={c} scope="col" className={th}>{c}</th>)}
            {extra.map(({ h, i }) => <th key={i} scope="col" className={th}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const st = statusOf(s);
            return (
              <tr key={s.id}>
                <th scope="row" className={`${stickyNo} z-[5] whitespace-nowrap border-b border-line px-3 py-2 text-left align-top font-bold tabular-nums`}>
                  {s.number}
                  {s.missing_from_file && <span className="ml-1 rounded bg-accent-soft px-1 text-xs font-semibold text-accent">파일에 없음</span>}
                </th>
                <td className="whitespace-nowrap">
                  <span className={`mr-1.5 inline-block h-2.5 w-2.5 rounded-full align-middle ${DOT[st]}`} aria-hidden />
                  {STATUS_LABEL[st]}
                </td>
                <td className="whitespace-nowrap">{s.sponsor_name}</td>
                <td className="whitespace-nowrap tabular-nums">{dashPhone(s.sponsor_phone)}</td>
                <td className="whitespace-nowrap tabular-nums">{s.registered_at && `${when(s.registered_at)} (${s.registered_via ?? ""})`}</td>
                <td className="whitespace-nowrap tabular-nums">{s.sent_at && `${when(s.sent_at)} (${s.sent_via ?? ""})`}</td>
                <td className="whitespace-nowrap">
                  {actions && <div className="flex gap-1">
                    {st === "none" && <button className="btn btn-sm" disabled={disabled} aria-label={`${s.number}번 대신 등록`} onClick={() => onRegister(s)}>대신 등록</button>}
                    {st === "registered" && <button className="btn btn-sm" disabled={disabled} aria-label={`${s.number}번 발송 완료 처리`} onClick={() => onSent(s, true)}>발송 완료 처리</button>}
                    {st === "sent" && <button className="btn btn-sm" disabled={disabled} aria-label={`${s.number}번 발송 완료 되돌리기`} onClick={() => onSent(s, false)}>완료 되돌리기</button>}
                    {st !== "none" && <button className="btn btn-sm" disabled={disabled} aria-label={`${s.number}번 등록 풀기`} onClick={() => onUnregister(s)}>등록 풀기</button>}
                  </div>}
                </td>
                {extra.map(({ i }) => (
                  <td key={i} className="min-w-24 max-w-72 whitespace-pre-wrap break-words" title={s.cells[i] ?? ""}>
                    <span className="line-clamp-3">{s.cells[i] ?? ""}</span>
                  </td>
                ))}
              </tr>
            );
          })}
          {rows.length === 0 && (
            <tr><td colSpan={7 + extra.length} className="py-8 text-center text-muted">조건에 맞는 사연이 없습니다.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
