"use client";
import { useRef, useState } from "react";
import { applyRoster, previewRoster } from "@/lib/actions/angel-admin";
import type { RosterPreview } from "@/lib/angel-server";
import { safe } from "./shared";

const SHOW = 20;
function Nums({ label, list }: { label: string; list: number[] }) {
  if (list.length === 0) return null;
  const more = list.length - SHOW;
  return <p className="text-sm text-muted">{label}: {list.slice(0, SHOW).join(", ")}{more > 0 ? ` 외 ${more}건` : ""}</p>;
}

/** 명단 올리기: 파일을 고르면 미리보기, 확인하면 같은 파일로 반영 */
export default function RosterPanel({ eventId, onApplied, onClose }: { eventId: string; onApplied: (msg: string) => void; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<RosterPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const form = (f: File) => {
    const fd = new FormData();
    fd.set("file", f);
    return fd;
  };

  const pick = async (f: File | undefined) => {
    setPreview(null);
    setError(null);
    setFile(f ?? null);
    if (!f) return;
    setBusy(true);
    const r = await safe(() => previewRoster(eventId, form(f)));
    setBusy(false);
    if (r.ok) setPreview(r.data);
    else setError(r.error);
  };

  const apply = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    const r = await safe(() => applyRoster(eventId, form(file)));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setFile(null);
    setPreview(null);
    if (input.current) input.current.value = "";
    onApplied("명단을 반영했습니다.");
  };

  return (
    <section className="card p-4" aria-label="명단 올리기">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="angel-roster-file">엑셀 파일(.xlsx)</label>
          <input id="angel-roster-file" ref={input} type="file" accept=".xlsx" disabled={busy} onChange={(e) => pick(e.target.files?.[0])} className="text-base" />
        </div>
        <button className="btn btn-sm ml-auto" onClick={onClose} disabled={busy}>닫기</button>
      </div>
      {busy && !preview && <p className="mt-3 text-muted" role="status">처리하는 중입니다…</p>}
      {error && <p role="alert" className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-danger">{error}</p>}
      {preview && (
        <div className="mt-3 space-y-1">
          <p className="font-semibold">
            새로 추가 {preview.added}건 · 내용 바뀜 {preview.changed}건 · 파일에 없는 번호 {preview.missing.length}건 · 파일에서 후원자가 들어가는 번호 {preview.sponsorFromFile.length}건 · 발송날짜만 있어 무시한 번호 {preview.sentWithoutSponsor.length}건
          </p>
          <Nums label="파일에 없는 번호" list={preview.missing} />
          <Nums label="파일에서 후원자가 들어가는 번호" list={preview.sponsorFromFile} />
          <Nums label="발송날짜만 있어 무시한 번호" list={preview.sentWithoutSponsor} />
          <div className="pt-2">
            <button className="btn btn-primary" onClick={apply} disabled={busy}>반영</button>
          </div>
        </div>
      )}
    </section>
  );
}
