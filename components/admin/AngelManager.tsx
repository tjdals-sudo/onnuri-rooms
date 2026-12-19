"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { adminSetSent, createEvent, setEventOpen, setEventPrefix } from "@/lib/actions/angel-admin";
import { PREFIX_LOCKED } from "@/lib/angel";
import type { ActionResult } from "@/lib/types";
import { useRealtimeRefresh } from "@/lib/use-realtime-refresh";
import { RegisterDialog, UnregisterDialog, UnsentDialog, WipeDialog } from "./angel/Dialogs";
import RosterPanel from "./angel/RosterPanel";
import { safe, statusOf, STATUS_LABEL, type AdminStory, type AngelEvent, type Status } from "./angel/shared";
import StoryTable from "./angel/StoryTable";

export type { AdminStory, AngelEvent };

type Filter = "all" | Status;
const FILTERS: Filter[] = ["all", "none", "registered", "sent"];

/** 번호 앞자리. 저장하면 행사 값이 바뀌어 key 가 달라지므로 입력칸도 저장된 값으로 다시 시작한다 */
function PrefixForm({ saved, busy, locked, onSave }: { saved: string; busy: boolean; locked: boolean; onSave: (prefix: string) => void }) {
  const [v, setV] = useState(saved);
  return (
    <form className="card space-y-1 p-4" onSubmit={(e) => { e.preventDefault(); onSave(v.trim()); }}>
      <div className="flex items-end gap-2">
        <div>
          <label className="label" htmlFor="angel-prefix">번호 앞자리</label>
          <input id="angel-prefix" className="input w-32!" inputMode="numeric" maxLength={6} disabled={locked} aria-describedby="angel-prefix-help" value={v} onChange={(e) => setV(e.target.value)} />
        </div>
        <button className="btn" type="submit" disabled={busy || locked || v.trim() === saved}>저장</button>
      </div>
      <p id="angel-prefix-help" className="text-muted">앞자리가 9686이면 37번 사연은 968637로 입력합니다. 비워 두면 번호만 입력합니다.</p>
      {locked && <p className="font-semibold">{PREFIX_LOCKED}</p>}
      {saved && <p>후원자 입력 예: {saved}1 (1번), {saved}100 (100번)</p>}
    </form>
  );
}

export default function AngelManager({ events, current, stories }: { events: AngelEvent[]; current: AngelEvent | null; stories: AdminStory[] }) {
  const router = useRouter();
  // 표 전체를 다시 읽으므로 신호는 3초에 한 번, 폴링은 5분마다 탭이 보일 때만
  useRealtimeRefresh(() => router.refresh(), 300_000, "angel-admin", 3000, true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [newYear, setNewYear] = useState(String(new Date().getFullYear()));
  const [upload, setUpload] = useState(false);
  const [dialog, setDialog] = useState<{ kind: "register" | "unregister" | "unsent"; story: AdminStory } | { kind: "wipe" } | null>(null);

  const counts = useMemo(() => {
    const c = { all: stories.length, none: 0, registered: 0, sent: 0 };
    for (const s of stories) c[statusOf(s)]++;
    return c;
  }, [stories]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    return stories.filter((s) => {
      if (filter !== "all" && statusOf(s) !== filter) return false;
      if (!q) return true;
      return (
        String(s.number) === q ||
        (s.sponsor_name ?? "").toLowerCase().includes(q) ||
        (digits !== "" && (s.sponsor_phone ?? "").replace(/\D/g, "").includes(digits))
      );
    });
  }, [stories, filter, query]);

  /** 서버 액션 한 번: 진행 중에는 컨트롤을 잠그고, 성공하면 새로 읽는다 */
  const act = async <T,>(fn: () => Promise<ActionResult<T>>, msg?: string) => {
    setBusy(true);
    setError(null);
    setToast(null);
    const r = await safe(fn);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (msg) setToast(msg);
    router.refresh();
    return r;
  };
  const done = (msg: string) => {
    setDialog(null);
    setUpload(false);
    setToast(msg);
    router.refresh();
  };

  const create = async () => {
    const r = await act(() => createEvent(Number(newYear)), `${newYear}년 행사를 만들었습니다.`);
    if (r?.ok) router.push(`/admin/angel?event=${r.data.id}`);
  };

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/angel`);
      setToast("후원자용 주소를 복사했습니다.");
    } catch {
      setError("복사하지 못했습니다. 주소를 직접 선택해 복사해 주세요.");
    }
  };

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="card bg-danger/10 p-3 text-danger">{error}</p>}
      {toast && <p role="status" className="card border-ok/40 bg-green-50 p-3 text-ok">{toast}</p>}

      <section className="card flex flex-wrap items-end gap-3 p-4">
        {events.length > 0 && (
          <div>
            <label className="label" htmlFor="angel-event">행사</label>
            <select id="angel-event" className="input w-auto!" value={current?.id ?? ""} onChange={(e) => { setUpload(false); setDialog(null); router.push(`/admin/angel?event=${e.target.value}`); }}>
              {events.map((e) => <option key={e.id} value={e.id}>{e.year}년{e.is_open ? " (열림)" : ""}</option>)}
            </select>
          </div>
        )}
        <form className="flex items-end gap-1" onSubmit={(e) => { e.preventDefault(); create(); }}>
          <div>
            <label className="label" htmlFor="angel-year">연도</label>
            <input id="angel-year" className="input w-24!" inputMode="numeric" value={newYear} onChange={(e) => setNewYear(e.target.value)} />
          </div>
          <button className="btn" type="submit" disabled={busy || !/^\d{4}$/.test(newYear)}>새 행사 만들기</button>
        </form>
        {current && (
          <div className="ml-auto flex flex-wrap gap-2">
            <button className="btn" disabled={busy} onClick={() => act(() => setEventOpen(current.id, !current.is_open), current.is_open ? "행사를 닫았습니다." : "행사를 열었습니다.")}>
              {current.is_open ? "닫기" : "열기"}
            </button>
            <button className="btn" disabled={busy} aria-expanded={upload} onClick={() => setUpload((v) => !v)}>명단 올리기</button>
            <a className="btn" href={`/api/angel-export?event=${current.id}`}>엑셀 내려받기</a>
            <button className="btn btn-danger" disabled={busy} onClick={() => setDialog({ kind: "wipe" })}>개인정보 지우기</button>
          </div>
        )}
      </section>

      {!current && <p className="card p-6 text-center text-muted">아직 행사가 없습니다. 연도를 넣고 새 행사를 만들어 주세요.</p>}

      {current && (
        <>
          {current.is_open && (
            <p className="flex flex-wrap items-center gap-2">
              후원자용 주소 <code className="rounded bg-accent-soft px-2 py-0.5 font-semibold text-accent">/angel</code>
              <button className="btn btn-sm" onClick={copyUrl}>복사</button>
            </p>
          )}
          <PrefixForm key={`${current.id}:${current.number_prefix}`} saved={current.number_prefix} busy={busy} locked={current.is_open}
            onSave={(p) => act(() => setEventPrefix(current.id, p), p ? "번호 앞자리를 저장했습니다." : "번호 앞자리를 비웠습니다.")} />
          {current.wiped_at && <p className="text-muted">이 행사는 개인정보를 지웠습니다. 번호와 등록·발송 시각만 남아 있습니다. 새 명단을 올리기 전에는 줄 처리 버튼이 나오지 않습니다.</p>}
          {upload && <RosterPanel key={current.id} eventId={current.id} onApplied={done} onClose={() => setUpload(false)} />}

          <p className="font-semibold" aria-live="polite">
            전체 {counts.all} · 미등록 {counts.none} · 등록·미발송 {counts.registered} · 발송 완료 {counts.sent}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            {FILTERS.map((f) => (
              <button key={f} className={`chip ${filter === f ? "chip-active" : ""}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {f === "all" ? "전체" : STATUS_LABEL[f]}
              </button>
            ))}
            <div className="ml-auto w-full sm:w-64">
              <label className="sr-only" htmlFor="angel-search">번호·후원자 이름·전화 찾기</label>
              <input id="angel-search" className="input" type="search" placeholder="번호·이름·전화 찾기" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
          </div>

          <StoryTable
            headers={current.headers ?? []}
            rows={shown}
            disabled={busy}
            actions={!current.wiped_at}
            onRegister={(story) => setDialog({ kind: "register", story })}
            onUnregister={(story) => setDialog({ kind: "unregister", story })}
            onSent={(s, sent) => (sent ? act(() => adminSetSent(s.id, true), `${s.number}번을 발송 완료로 처리했습니다.`) : setDialog({ kind: "unsent", story: s }))}
          />
        </>
      )}

      {dialog?.kind === "register" && <RegisterDialog story={dialog.story} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "unregister" && <UnregisterDialog story={dialog.story} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "unsent" && <UnsentDialog story={dialog.story} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "wipe" && current && <WipeDialog key={current.id} event={current} onClose={() => setDialog(null)} onDone={done} />}
    </div>
  );
}
