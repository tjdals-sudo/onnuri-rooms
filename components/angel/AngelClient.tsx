"use client";
import { useEffect, useRef, useState } from "react";
import { findMyStory, lookupStory, markSent, registerSponsor } from "@/lib/actions/angel";
import { RECHECK, type PublicStory } from "@/lib/angel";
import type { MyStory } from "@/lib/angel-server";
import type { ActionResult } from "@/lib/types";

type Step = "number" | "confirm" | "address";
const RETRY = "잠시 후 다시 시도해 주세요.";
const TAKEN = "이미 후원자가 정해진 사연입니다. 사연지를 들고 계시다면 행정실로 알려주세요.";
const INPUT = "input !min-h-[52px] !text-lg";
const BTN = "btn w-full !min-h-[52px] !text-lg";

const sentLabel = (iso: string) =>
  `${new Date(iso).toLocaleDateString("ko-KR", { month: "long", day: "numeric", timeZone: "Asia/Seoul" })} 발송 완료`;

export default function AngelClient() {
  const [step, setStep] = useState<Step>("number");
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [story, setStory] = useState<PublicStory | null>(null);
  const [taken, setTaken] = useState(false);
  const [mine, setMine] = useState<MyStory | null>(null);
  const [recheck, setRecheck] = useState(false); // "내 사연 확인": 번호+전화만 받는 화면
  const [asking, setAsking] = useState(false); // 선물 보냈어요 재확인
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  // 단계가 바뀌면 새 제목으로 초점을 옮겨 화면 읽기 프로그램이 알려 주게 한다.
  useEffect(() => heading.current?.focus(), [step, recheck]);

  async function run<T>(fn: () => Promise<ActionResult<T>>, onOk: (d: T) => void) {
    setPending(true);
    setError("");
    try {
      const r = await fn();
      if (r.ok) onOk(r.data);
      else {
        setError(r.error);
        if (r.error === RECHECK) setStep("number"); // 앞자리가 바뀐 경우: 처음부터 다시
      }
    } catch {
      setError(RETRY);
    } finally {
      setPending(false);
    }
  }

  const show = (m: MyStory) => {
    setMine(m);
    setAsking(false);
    setRecheck(false);
    setStep("address");
  };
  const err = error && (
    <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 font-semibold text-danger">
      {error}
    </p>
  );
  const h = "text-2xl font-bold text-accent outline-none";

  if (step === "address" && mine) {
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(`(${mine.zip}) ${mine.address}`);
        setCopied(true);
      } catch {
        setError("복사하지 못했습니다. 주소를 길게 눌러 복사해 주세요.");
      }
    };
    return (
      <div className="space-y-5">
        <h1 ref={heading} tabIndex={-1} className={h}>
          {mine.number}번 등록 완료
        </h1>
        <dl className="card space-y-3 p-4">
          <div><dt className="text-lg font-semibold text-muted">받는 분</dt><dd>{mine.recipient}</dd></div>
          <div><dt className="text-lg font-semibold text-muted">연락처</dt><dd>{mine.phone}</dd></div>
          <div><dt className="text-lg font-semibold text-muted">주소</dt><dd className="break-words">({mine.zip}) {mine.address}</dd></div>
          <div><dt className="text-lg font-semibold text-muted">선물 내용</dt><dd className="break-words">{mine.gift}</dd></div>
        </dl>
        <button type="button" className={BTN} onClick={copy}>{copied ? "복사했습니다" : "주소 복사"}</button>
        {err}
        {mine.sentAt ? (
          <p className="text-center text-xl font-bold text-ok">{sentLabel(mine.sentAt)}</p>
        ) : asking ? (
          <div className="space-y-3">
            <p className="font-semibold">선물을 보내셨나요? 발송 완료로 기록합니다.</p>
            <button type="button" className={`${BTN} btn-primary`} disabled={pending} onClick={() => run(() => markSent(number, phone), show)}>
              {pending ? "기록 중…" : "네, 보냈습니다"}
            </button>
            <button type="button" className={BTN} disabled={pending} onClick={() => setAsking(false)}>아직이에요</button>
          </div>
        ) : (
          <div className="space-y-3">
            <p>보내신 뒤 눌러주세요.</p>
            <button type="button" className={`${BTN} btn-primary`} onClick={() => { setError(""); setAsking(true); }}>선물 보냈어요</button>
          </div>
        )}
        <p className="text-lg text-muted">이 화면을 캡처해 두시면 편합니다. 다시 보려면 후원번호와 전화번호로 &lsquo;내 사연 확인&rsquo;을 누르세요.</p>
      </div>
    );
  }

  if (step === "confirm" && story) {
    const link = story.link.trim();
    return (
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => (taken ? findMyStory(number, phone) : registerSponsor(number, story.number, name, phone)), show);
        }}
      >
        <h1 ref={heading} tabIndex={-1} className="text-5xl font-extrabold text-accent outline-none">{story.number}번</h1>
        <div className="card space-y-3 p-4">
          <p className="font-semibold">{[story.gender, /^\d+$/.test(story.age.trim()) ? `${story.age.trim()}세` : story.age].filter(Boolean).join(" · ")}</p>
          <p className="whitespace-pre-wrap break-words">{story.story}</p>
          <p className="break-words"><span className="font-semibold text-muted">선물 </span>{story.gift}</p>
          {/^https?:\/\//i.test(link) ? (
            <a href={link} target="_blank" rel="noopener noreferrer" className="block font-semibold text-accent underline">선물 링크 열기</a>
          ) : link ? (
            <p className="break-all text-base text-muted">{link}</p>
          ) : null}
        </div>
        {taken ? (
          <>
            <p role="status" className="font-semibold">{TAKEN}</p>
            <p>직접 등록하셨다면 전화번호를 넣고 확인하세요.</p>
            <PhoneField value={phone} onChange={setPhone} />
            {err}
            <button type="submit" className={`${BTN} btn-primary`} disabled={pending}>{pending ? "확인 중…" : "내 사연 확인"}</button>
          </>
        ) : (
          <>
            <div>
              <label className="label !text-lg" htmlFor="sp-name">이름</label>
              <input id="sp-name" className={INPUT} autoComplete="name" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <PhoneField value={phone} onChange={setPhone} />
            {err}
            <p className="font-semibold">손에 든 사연지와 같은 내용인가요? 등록하면 직접 취소할 수 없습니다.</p>
            <button type="submit" className={`${BTN} btn-primary`} disabled={pending}>{pending ? "등록 중…" : "제가 하겠습니다"}</button>
          </>
        )}
        <button type="button" className={BTN} disabled={pending} onClick={() => { setError(""); setStep("number"); }}>번호 다시 넣기</button>
      </form>
    );
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (recheck) run(() => findMyStory(number, phone), show);
        else run(() => lookupStory(number), (d) => { setStory(d.story); setTaken(d.taken); setStep("confirm"); });
      }}
    >
      <h1 ref={heading} tabIndex={-1} className={h}>{recheck ? "내 사연 확인" : "엔젤트리"}</h1>
      <div>
        <label className="label !text-lg" htmlFor="sp-number">후원번호</label>
        <input id="sp-number" className={INPUT} inputMode="numeric" required aria-describedby="sp-number-help" value={number} onChange={(e) => setNumber(e.target.value)} />
        <p id="sp-number-help" className="mt-1 text-muted">사연지나 안내판에 적힌 후원번호를 그대로 넣어 주세요.</p>
      </div>
      {recheck && <PhoneField value={phone} onChange={setPhone} />}
      {err}
      <button type="submit" className={`${BTN} btn-primary`} disabled={pending}>
        {pending ? "확인 중…" : recheck ? "내 사연 확인" : "사연 보기"}
      </button>
      <div className="space-y-3 border-t border-line pt-5">
        {!recheck && <p>이미 등록하셨나요?</p>}
        <button type="button" className={BTN} disabled={pending} onClick={() => { setError(""); setRecheck(!recheck); }}>
          {recheck ? "처음으로" : "내 사연 확인"}
        </button>
      </div>
    </form>
  );
}

function PhoneField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="label !text-lg" htmlFor="sp-phone">전화번호</label>
      <input id="sp-phone" className={INPUT} type="tel" inputMode="numeric" autoComplete="tel" required value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
