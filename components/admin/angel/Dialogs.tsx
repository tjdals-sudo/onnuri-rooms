"use client";
import { useState, type ReactNode } from "react";
import { adminRegister, adminSetSent, adminUnregister, wipeEvent } from "@/lib/actions/angel-admin";
import { safe, type AdminStory, type AngelEvent } from "./shared";

/** 기존 ConflictDialog 와 같은 모양의 확인창 틀 */
function Modal({ title, error, children, actions }: { title: string; error: string | null; children: ReactNode; actions: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal aria-label={title}>
      <div className="card w-full max-w-md p-5">
        <h3 className="text-lg font-bold">{title}</h3>
        <div className="mt-2 space-y-3">{children}</div>
        {error && <p role="alert" className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-danger">{error}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">{actions}</div>
      </div>
    </div>
  );
}

type Done = (msg: string) => void;

export function RegisterDialog({ story, onClose, onDone }: { story: AdminStory; onClose: () => void; onDone: Done }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError(null);
    const r = await safe(() => adminRegister(story.id, name, phone));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onDone(`${story.number}번을 ${name.trim()} 님으로 등록했습니다.`);
  };
  return (
    <Modal
      title={`${story.number}번 대신 등록`}
      error={error}
      actions={
        <>
          <button className="btn" onClick={onClose} disabled={busy}>취소</button>
          <button className="btn btn-primary" onClick={submit} disabled={busy || !name.trim() || !phone.trim()}>등록</button>
        </>
      }
    >
      <p className="text-sm text-muted">쪽지로 낸 분을 대신 등록합니다. 한 전화번호 3건 제한은 받지 않습니다.</p>
      <div>
        <label className="label" htmlFor="angel-reg-name">후원자 이름</label>
        <input id="angel-reg-name" className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus />
      </div>
      <div>
        <label className="label" htmlFor="angel-reg-phone">후원자 전화번호</label>
        <input id="angel-reg-phone" className="input" inputMode="tel" value={phone} maxLength={40} onChange={(e) => setPhone(e.target.value)} />
      </div>
    </Modal>
  );
}

export function UnregisterDialog({ story, onClose, onDone }: { story: AdminStory; onClose: () => void; onDone: Done }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError(null);
    const r = await safe(() => adminUnregister(story.id));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onDone(`${story.number}번의 등록을 풀었습니다.`);
  };
  return (
    <Modal
      title="등록을 풀까요?"
      error={error}
      actions={
        <>
          <button className="btn" onClick={onClose} disabled={busy}>취소</button>
          <button className="btn btn-danger" onClick={submit} disabled={busy}>등록 풀기</button>
        </>
      }
    >
      <p>{story.number}번 {story.sponsor_name} 님의 등록을 풉니다. 이 번호는 다시 비게 됩니다.</p>
    </Modal>
  );
}

export function UnsentDialog({ story, onClose, onDone }: { story: AdminStory; onClose: () => void; onDone: Done }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError(null);
    const r = await safe(() => adminSetSent(story.id, false));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onDone(`${story.number}번의 발송 완료를 되돌렸습니다.`);
  };
  return (
    <Modal
      title="발송 완료를 되돌릴까요?"
      error={error}
      actions={
        <>
          <button className="btn" onClick={onClose} disabled={busy}>취소</button>
          <button className="btn btn-danger" onClick={submit} disabled={busy}>완료 되돌리기</button>
        </>
      }
    >
      <p>{story.number}번의 발송 완료를 되돌립니다. 발송 시각이 지워집니다.</p>
    </Modal>
  );
}

/** 개인정보 지우기: 첫 확인 뒤 연도를 직접 입력해야 지울 수 있다 */
export function WipeDialog({ event, onClose, onDone }: { event: AngelEvent; onClose: () => void; onDone: Done }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError(null);
    const r = await safe(() => wipeEvent(event.id));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onDone(`${event.year}년 행사의 개인정보를 지웠습니다.`);
  };
  return step === 1 ? (
    <Modal
      title="개인정보 지우기"
      error={null}
      actions={
        <>
          <button className="btn" onClick={onClose}>취소</button>
          <button className="btn btn-danger" onClick={() => setStep(2)}>예, 내려받았습니다</button>
        </>
      }
    >
      <p>{event.year}년 행사의 사연자 정보와 후원자 이름·전화번호를 모두 지웁니다. 되돌릴 수 없습니다. 먼저 엑셀을 내려받으셨나요?</p>
    </Modal>
  ) : (
    <Modal
      title="마지막 확인"
      error={error}
      actions={
        <>
          <button className="btn" onClick={onClose} disabled={busy}>취소</button>
          <button className="btn btn-danger" onClick={submit} disabled={busy || typed.trim() !== String(event.year)}>모두 지우기</button>
        </>
      }
    >
      <label className="label" htmlFor="angel-wipe-year">계속하려면 행사 연도({event.year})를 입력해 주세요.</label>
      <input id="angel-wipe-year" className="input" inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
    </Modal>
  );
}
