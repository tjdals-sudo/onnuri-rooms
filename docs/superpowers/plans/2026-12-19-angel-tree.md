# 엔젤트리 후원 웹 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 후원자가 휴대폰에서 후원번호로 사연을 확인하고 이름·전화번호를 남기면 주소를 보며, 간사님이 등록·발송 여부를 실시간 표로 보고 명단을 엑셀로 올리고 내려받는 기능을 장소예약 웹에 추가한다.

**Architecture:** Supabase에 행사·사연 표 두 개를 추가하고 로그인하지 않은 접근은 전부 막는다. 후원자 화면(`/angel`)의 조회·등록은 서버 액션이 서비스 키로 처리하며 화면별로 정해진 칸만 돌려준다. 등록은 DB 함수 하나가 원자적으로 처리한다. 관리자 화면은 기존 로그인과 `is_admin()` 정책을 그대로 쓴다.

**Tech Stack:** Next.js 16.3.8(App Router, 서버 액션), Supabase(Postgres, RLS, Realtime broadcast), exceljs, Tailwind 4, vitest. 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-12-19-angel-tree-design.md`

## Global Constraints

- 유료 서비스·새 의존성 금지. Vercel·Supabase 무료 구간 안에서만.
- 이 프로젝트의 Next.js는 학습된 것과 다르다. 각 태스크에서 코드를 쓰기 전에 `node_modules/next/dist/docs/`의 해당 안내(서버 액션, cookies, route handler, 파일 업로드 크기 제한)를 읽는다.
- 색은 `app/globals.css`의 기존 토큰(`accent` #1f3a6e, `surface`, `accent-soft`, `line`, `ok`, `danger`)만 쓴다. 갈색·크림·베이지 금지.
- `package.json` 버전과 푸터 버전은 건드리지 않는다.
- 받는사람·연락처·우편번호·주소는 등록이 끝난 요청의 응답에만 담는다.
- 엔젤트리 표에는 `audit_logs` 트리거를 붙이지 않는다.
- 실제 명단 파일은 저장소에 넣지 않는다. 시험은 지어낸 명단으로 한다.
- 한 전화번호 3건: `MAX_PER_PHONE = 3`. 한 기기 3건: `MAX_PER_DEVICE = 3`.
- 화면 문구는 한국어. 태스크 6·7의 화면 문구는 끝낼 때 `watermarks-remover:clean-user-facing-text`를 적용한다.
- 운영에 영향을 주는 일(`supabase db push`, 관리자 비밀번호 변경, main push)은 실행 직전에 사용자에게 확인한다.

## Review Focus

스펙이 직접 말하지 않지만 실제로 부딪힐 입력. 각 줄의 시험은 괄호 안 태스크에 넣었다.

1. 엑셀 칸이 글자가 아니라 숫자·날짜·하이퍼링크인 경우. 번호 `1`이 숫자 칸, 연락처가 숫자 칸이라 앞 0이 빠진 `1012345678`, 링크가 하이퍼링크 칸. 글자로 읽고 전화번호는 0을 되살려야 한다. (태스크 2, 3)
2. 전화번호를 `010-1234-5678`, `010 1234 5678`, `+82 10-1234-5678`로 넣는 경우. 모두 같은 번호로 본다. (태스크 2)
3. 후원번호를 `037`, ` 37 `, `37번`으로 넣는 경우. 37로 읽는다. `0`, `abc`, 빈 값은 "번호를 확인해 주세요". (태스크 2)
4. "제가 하겠습니다"를 두 번 누르거나, 같은 전화번호로 같은 번호를 다시 등록하는 경우. 거절하지 않고 주소 화면을 다시 보여준다. (태스크 1)
5. 엑셀이 아닌 파일, 빈 시트, 제목 줄이 없는 파일을 올리는 경우. 오류 화면이 아니라 안내 문구가 나온다. (태스크 2, 3)

---

## 파일 구성

| 파일 | 역할 |
|---|---|
| `supabase/migrations/20261219000000_angel_tree.sql` | 표, RLS, 등록 함수, 변경 방송 트리거 |
| `lib/angel.ts` | 순수 함수: 번호·전화번호 읽기, 명단 읽기, 화면별 칸 고르기, 다시 올리기 계산 |
| `lib/angel-excel.ts` | 엑셀 파일 ↔ 줄 배열 |
| `lib/actions/angel.ts` | 후원자용 서버 액션 (서비스 키) |
| `lib/actions/angel-admin.ts` | 관리자용 서버 액션 (로그인 세션) |
| `app/angel/page.tsx`, `components/angel/AngelClient.tsx` | 후원자 화면 |
| `app/admin/(protected)/angel/page.tsx`, `components/admin/AngelManager.tsx` | 관리자 화면 |
| `app/api/angel-export/route.ts` | 엑셀 내려받기 |
| `tests/unit/angel.test.ts`, `tests/unit/angel-excel.test.ts`, `tests/angel-db.test.ts` | 시험 |
| 수정: `lib/use-realtime-refresh.ts`, `components/admin/AdminNav.tsx`, `app/robots.ts`, `scripts/create-admins.ts` | |

---

### Task 1: DB 표와 등록 함수

**Files:**
- Create: `supabase/migrations/20261219000000_angel_tree.sql`
- Test: `tests/angel-db.test.ts`

**Interfaces:**
- Produces:
  - 표 `angel_events(id uuid pk, year int unique not null, is_open boolean not null default false, headers jsonb not null default '[]', wiped_at timestamptz, created_at timestamptz default now())`. `is_open`이 참인 줄은 하나만 허용하는 부분 유일 인덱스.
  - 표 `angel_stories(id uuid pk, event_id uuid not null references angel_events on delete cascade, number int not null, cells jsonb not null default '[]', sponsor_name text, sponsor_phone text, registered_at timestamptz, registered_via text, sent_at timestamptz, sent_via text, missing_from_file boolean not null default false, unique(event_id, number))`. `registered_via`, `sent_via`는 `'본인' | '관리자' | '파일'`만 허용.
  - 상태는 열로 두지 않는다. `sent_at` 있음 → 발송 완료, `registered_at` 있음 → 등록·미발송, 둘 다 없음 → 미등록.
  - 함수 `angel_register(p_event uuid, p_number int, p_name text, p_phone text) returns text`. 돌려주는 값: `'ok' | 'not_found' | 'taken' | 'limit'`. `service_role`만 실행할 수 있다.
  - 방송: `angel_stories`가 바뀌면 채널 `angel-admin`에 이벤트 `change`, 내용 `{}`.

- [ ] **Step 1: 브랜치를 만들고 설계서와 계획을 커밋**

```bash
git switch -c angel-tree
git add -- docs/superpowers
git commit -m "엔젤트리: 설계서와 구현 계획" -- docs/superpowers
```

- [ ] **Step 2: 실패하는 시험 작성** (`tests/angel-db.test.ts`)

`tests/db.test.ts`의 접속 방식과 `describe.skipIf`를 따른다. 서비스 키(`SUPABASE_SECRET_KEY`)가 없으면 건너뛴다. 시험 행사는 `year: 2031`, 닫힌 상태로 만들고 `afterAll`에서 지운다. 사연 1~5번을 넣는다.

```ts
it("로그인하지 않으면 사연을 읽지 못한다", async () => {
  const { data } = await anon.from("angel_stories").select("id").eq("event_id", eventId);
  expect(data).toEqual([]);
});
it("anon 은 등록 함수를 부르지 못한다", async () => {
  const { error } = await anon.rpc("angel_register", { p_event: eventId, p_number: 1, p_name: "가", p_phone: "01000000001" });
  expect(error).not.toBeNull();
});
it("빈 번호에 등록된다", async () => {
  expect(await reg(1, "가", "01000000001")).toBe("ok");
  const row = await story(1);
  expect(row.sponsor_phone).toBe("01000000001");
  expect(row.registered_via).toBe("본인");
  expect(row.registered_at).not.toBeNull();
});
it("다른 사람이 같은 번호에 등록하면 taken", async () => {
  expect(await reg(1, "나", "01000000002")).toBe("taken");
});
it("같은 전화번호로 같은 번호를 다시 등록하면 ok 이고 등록 시각이 그대로다", async () => {
  const before = (await story(1)).registered_at;
  expect(await reg(1, "가", "01000000001")).toBe("ok");
  expect((await story(1)).registered_at).toBe(before);
});
it("없는 번호는 not_found", async () => {
  expect(await reg(999, "가", "01000000001")).toBe("not_found");
});
it("한 전화번호의 4번째 등록은 limit", async () => {
  expect(await reg(2, "가", "01000000001")).toBe("ok");
  expect(await reg(3, "가", "01000000001")).toBe("ok");
  expect(await reg(4, "가", "01000000001")).toBe("limit");
});
it("동시에 두 사람이 같은 번호를 누르면 한 사람만 된다", async () => {
  const r = await Promise.all([reg(5, "다", "01000000003"), reg(5, "라", "01000000004")]);
  expect(r.sort()).toEqual(["ok", "taken"]);
});
```

- [ ] **Step 3: 시험이 실패하는지 확인**

Run: `npx vitest run tests/angel-db.test.ts`
Expected: FAIL (`angel_stories` 표가 없다는 오류)

- [ ] **Step 4: 마이그레이션 작성**

- 두 표에 RLS를 켜고 정책은 `for all to authenticated using (public.is_admin()) with check (public.is_admin())` 하나씩. anon 정책은 만들지 않는다.
- `angel_register`는 `security definer set search_path = public`. 순서:
  1. `perform pg_advisory_xact_lock(hashtext(p_event::text || p_phone));`
  2. 그 번호의 줄이 없으면 `'not_found'`.
  3. 그 줄의 `sponsor_phone = p_phone`이면 `'ok'` (아무것도 바꾸지 않음).
  4. 그 행사에서 `sponsor_phone = p_phone`인 줄이 3개 이상이면 `'limit'`.
  5. `update ... set sponsor_name, sponsor_phone, registered_at = now(), registered_via = '본인' where event_id = p_event and number = p_number and registered_at is null`. 바뀐 줄이 없으면 `'taken'`, 있으면 `'ok'`.
- `revoke all on function public.angel_register from public, anon, authenticated; grant execute ... to service_role;`
- 방송 트리거는 `20261003000000_init.sql` 204~222행의 `realtime.send` 방식과 예외 처리를 따르되 채널만 `'angel-admin'`, 내용은 빈 객체.

- [ ] **Step 5: 운영 DB에 반영** (사용자 확인 후. 새 표와 함수만 추가하며 기존 표는 바꾸지 않는다)

Run: `npx supabase db push`
Expected: `20261219000000_angel_tree.sql` 적용 완료

- [ ] **Step 6: 시험 통과 확인**

Run: `npx vitest run tests/angel-db.test.ts`
Expected: PASS 8건

- [ ] **Step 7: 커밋**

```bash
git add supabase/migrations/20261219000000_angel_tree.sql tests/angel-db.test.ts
git commit -m "엔젤트리: 행사·사연 표와 등록 함수"
```

---

### Task 2: 순수 함수 (`lib/angel.ts`)

**Files:**
- Create: `lib/angel.ts`
- Test: `tests/unit/angel.test.ts`

**Interfaces:**
- Produces:

```ts
export const MAX_PER_PHONE = 3;
export const MAX_PER_DEVICE = 3;
export type Via = "본인" | "관리자" | "파일";

/** '037', ' 37 ', '37번' → 37. 1 이상의 정수가 아니면 null */
export function parseStoryNumber(raw: string): number | null;
/** 숫자만 남긴다. +82 10… 과 앞 0 이 빠진 10자리(10…)는 010… 으로. 010 11자리가 아니면 null */
export function normalizePhone(raw: string): string | null;
/** 같은 제목이 여럿이면 첫 칸. 없으면 -1. 제목은 앞뒤 공백을 떼고 비교 */
export function col(headers: string[], name: string): number;

export interface PublicStory { number: number; gender: string; age: string; story: string; gift: string; link: string }
export interface PrivateStory extends PublicStory { recipient: string; phone: string; zip: string; address: string }
export function publicView(headers: string[], number: number, cells: string[]): PublicStory;
export function privateView(headers: string[], number: number, cells: string[]): PrivateStory;

export interface ParsedRoster { headers: string[]; rows: { number: number; cells: string[] }[] }
export function parseRoster(grid: string[][]): { ok: true; roster: ParsedRoster } | { ok: false; error: string };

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
export function planRoster(existing: StoryRow[], roster: ParsedRoster, year: number, now: Date): RosterPlan;
/** 'M/D', 'M월 D일', 'YYYY-MM-DD', 'YYYY. M. D' 를 그 해의 서울 정오로. 못 읽으면 now */
export function parseSentDate(text: string, year: number, now: Date): Date;
```

- 화면별 칸의 제목: `publicView`는 `성별, 나이, 사연, 선물, 링크`. `privateView`는 거기에 `받는사람, 연락처, 우편번호, 주소`. 제목이 없는 칸은 빈 글자.
- `parseRoster` 규칙: 제목 줄은 `번호`와 `주소`가 함께 있는 첫 줄. `번호, 주소, 사연, 선물` 중 없는 것이 있으면 `"제목 줄에 '사연' 칸이 없습니다"` 꼴로 거절. 제목 줄을 못 찾으면 `"'번호'와 '주소'가 있는 제목 줄을 찾지 못했습니다"`. 번호가 비었거나 `parseStoryNumber`가 null인 줄은 건너뛴다. 번호가 겹치면 `"번호 37이(가) 두 번 나옵니다"`로 거절. 줄이 하나도 없으면 `"사연이 한 줄도 없습니다"`. 각 줄의 `cells`는 제목 줄 길이에 맞춰 빈 글자로 채운다.
- `planRoster` 규칙은 스펙의 "다시 올릴 때"와 "파일로 들어오는 후원자의 예외" 그대로. 웹에 `registered_at`이 있는 번호는 후원자·발송 값을 그대로 두고 `cells`만 바꾼다. 없는 번호에 파일의 `후원자`가 있으면 `registered_via: "파일"`, `registered_at: now`, `sponsor_phone`은 `normalizePhone` 결과가 있으면 그것, 없으면 적힌 글자 그대로. `발송날짜`가 있으면 `sent_at: parseSentDate(...)`, `sent_via: "파일"`. 파일에 있는 번호는 `missing_from_file: false`.

- [ ] **Step 1: 실패하는 시험 작성**

```ts
const H = ["번호","받는사람","받는사람","성별","나이","관계","연락처","우편번호","주소","사연","선물","링크","작성자","작성자 연락처","작성자 공동체","작성자 다락방","후원자","후원자연락처","발송날짜","비고"];
const BLANK = ["후원자", "후원자연락처", "발송날짜"];
// 번호 칸은 n, 후원자 쪽 세 칸은 빈 글자, 두 번째 받는사람 칸은 '둘째칸', 나머지는 '제목+n'
const row = (n: string, over: Record<string, string> = {}) =>
  H.map((h, i) => (i === 0 ? n : over[h] ?? (BLANK.includes(h) ? "" : i === 2 ? "둘째칸" : `${h}${n}`)));

test("parseStoryNumber", () => {
  expect(["037", " 37 ", "37번"].map(parseStoryNumber)).toEqual([37, 37, 37]);
  expect(["0", "abc", "", "-3", "3.5"].map(parseStoryNumber)).toEqual([null, null, null, null, null]);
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
test("planRoster: 등록된 후원자는 유지하고 사연자 칸만 바꾼다", () => {
  const existing = [mk(1, row("1"), { sponsor_name: "가", sponsor_phone: "01000000001", registered_at: T0, registered_via: "본인" })];
  const p = planRoster(existing, roster([row("1", { 주소: "새주소", 후원자: "다른사람", 후원자연락처: "01099999999" })]), 2026, NOW);
  expect(p.changed).toBe(1);
  expect(p.sponsorFromFile).toEqual([]);
  expect(p.upserts[0]).toMatchObject({ sponsor_name: "가", sponsor_phone: "01000000001", registered_at: T0, registered_via: "본인" });
  expect(p.upserts[0].cells[col(H, "주소")]).toBe("새주소");
});
test("planRoster: 빈 번호에 파일의 후원자가 들어가고, 이상한 연락처는 그대로 둔다", () => {
  const p = planRoster([mk(1, row("1"))], roster([row("1", { 후원자: "쪽지", 후원자연락처: "모름", 발송날짜: "12/14" })]), 2026, NOW);
  expect(p.sponsorFromFile).toEqual([1]);
  expect(p.upserts[0]).toMatchObject({ sponsor_name: "쪽지", sponsor_phone: "모름", registered_via: "파일", sent_via: "파일" });
  expect(p.upserts[0].sent_at).toBe(new Date("2026-12-14T03:00:00.000Z").toISOString());
});
test("planRoster: 발송날짜만 있으면 무시하고 알린다", () => {
  const p = planRoster([], roster([row("1", { 후원자: "", 후원자연락처: "", 발송날짜: "12/14" })]), 2026, NOW);
  expect(p.added).toBe(1); expect(p.sentWithoutSponsor).toEqual([1]); expect(p.upserts[0].sent_at).toBeNull();
});
test("planRoster: 파일에 없는 번호는 missing 에만 들어가고 upserts 에는 없다", () => {
  const p = planRoster([mk(1, row("1")), mk(2, row("2"))], roster([row("1")]), 2026, NOW);
  expect(p.missing).toEqual([2]); expect(p.upserts.map((u) => u.number)).toEqual([1]);
});
test("planRoster: 같은 내용을 다시 올리면 바뀌는 것이 없다", () => {
  const p = planRoster([mk(1, row("1"))], roster([row("1")]), 2026, NOW);
  expect([p.added, p.changed, p.missing.length, p.sponsorFromFile.length]).toEqual([0, 0, 0, 0]);
});
test("parseSentDate", () => {
  const iso = (s: string) => parseSentDate(s, 2026, NOW).toISOString();
  expect(["12/14", "12월 14일", "2026-12-14", "2026. 12. 14"].map(iso)).toEqual(Array(4).fill("2026-12-14T03:00:00.000Z"));
  expect(parseSentDate("보냄", 2026, NOW)).toEqual(NOW);
});
```

`mk(number, cells, over?)`는 나머지 값이 null/false인 `StoryRow`, `roster(cellRows)`는 각 줄의 첫 칸을 번호로 읽어 `{ headers: H, rows: [{ number, cells }] }`를 만드는 시험 안 도우미다. `T0`, `NOW`는 고정한 시각이다.

- [ ] **Step 2: 실패 확인**

Run: `npx vitest run tests/unit/angel.test.ts`
Expected: FAIL (`lib/angel` 없음)

- [ ] **Step 3: `lib/angel.ts` 구현.** 서울 시각 변환은 `lib/time.ts`의 `seoulToUtc`를 쓴다.

- [ ] **Step 4: 통과 확인**

Run: `npx vitest run tests/unit/angel.test.ts && npm run typecheck`
Expected: PASS, 타입 오류 없음

- [ ] **Step 5: 커밋**

```bash
git add lib/angel.ts tests/unit/angel.test.ts
git commit -m "엔젤트리: 명단 읽기와 화면별 칸 고르기"
```

---

### Task 3: 엑셀 읽기·쓰기 (`lib/angel-excel.ts`)

**Files:**
- Create: `lib/angel-excel.ts`
- Test: `tests/unit/angel-excel.test.ts`

**Interfaces:**
- Consumes: `StoryRow`, `col`, `parseRoster` (Task 2)
- Produces:

```ts
/** 첫 시트를 글자 줄 배열로. 엑셀로 열 수 없으면 { ok: false, error: "엑셀(.xlsx) 파일만 올릴 수 있습니다" } */
export function readRosterFile(buf: ArrayBuffer): Promise<{ ok: true; grid: string[][] } | { ok: false; error: string }>;
/** 제목 줄 + 번호 순 줄. 후원자·후원자연락처·발송날짜 칸은 웹의 값으로 채운다. 발송날짜는 서울 날짜 'YYYY-MM-DD' */
export function buildRosterWorkbook(headers: string[], stories: StoryRow[]): Promise<Buffer>;
```

- 칸은 exceljs의 `cell.text`로 읽는다(숫자·날짜·하이퍼링크·수식 결과가 글자로 나온다). 시트 이름은 `엔젤트리`.
- 제목에 `후원자`, `후원자연락처`, `발송날짜`가 없으면 그 칸은 채우지 않고 넘어간다.

- [ ] **Step 1: 실패하는 시험 작성**

```ts
test("숫자·하이퍼링크 칸도 글자로 읽는다", async () => {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("s");
  ws.addRow(["번호", "연락처", "링크"]);
  ws.addRow([1, 1012345678, { text: "상품", hyperlink: "https://example.com/a" }]);
  const r = await readRosterFile(await wb.xlsx.writeBuffer() as ArrayBuffer);
  expect(r.ok && r.grid[1]).toEqual(["1", "1012345678", "상품"]);
});
test("엑셀이 아닌 파일은 안내 문구", async () => {
  expect(await readRosterFile(new TextEncoder().encode("번호,주소\n1,가").buffer as ArrayBuffer))
    .toEqual({ ok: false, error: "엑셀(.xlsx) 파일만 올릴 수 있습니다" });
});
test("내려받은 파일을 그대로 올리면 바뀌는 것이 없다", async () => {
  const stories = [mk(1, row("1"), { sponsor_name: "가", sponsor_phone: "01000000001", registered_at: T0, registered_via: "본인", sent_at: "2026-12-14T03:00:00.000Z", sent_via: "본인" }), mk(2, row("2"))];
  const buf = await buildRosterWorkbook(H, stories);
  const read = await readRosterFile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  const parsed = read.ok && parseRoster(read.grid);
  expect(parsed && parsed.ok).toBe(true);
  const g = (read as { grid: string[][] }).grid;
  expect([g[1][col(H, "후원자")], g[1][col(H, "후원자연락처")], g[1][col(H, "발송날짜")]]).toEqual(["가", "01000000001", "2026-12-14"]);
  const p = planRoster(stories, (parsed as { roster: ParsedRoster }).roster, 2026, NOW);
  expect([p.added, p.changed, p.missing.length, p.sponsorFromFile.length]).toEqual([0, 0, 0, 0]);
});
```

`H`, `row`, `mk`는 Task 2 시험의 도우미를 `tests/unit/angel-fixtures.ts`로 옮겨 두 시험이 함께 쓴다.

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run tests/unit/angel-excel.test.ts` — Expected: FAIL
- [ ] **Step 3: 구현.** `lib/excel.ts`가 exceljs를 쓰는 방식을 따른다.
- [ ] **Step 4: 통과 확인** — Run: `npm test && npm run typecheck` — Expected: 전부 PASS
- [ ] **Step 5: 커밋**

```bash
git add lib/angel-excel.ts tests/unit/angel-excel.test.ts tests/unit/angel-fixtures.ts tests/unit/angel.test.ts
git commit -m "엔젤트리: 명단 엑셀 읽기와 내려받기 파일 만들기"
```

---

### Task 4: 후원자용 서버 액션 (`lib/actions/angel.ts`)

**Files:**
- Create: `lib/actions/angel.ts`
- Test: `tests/angel-db.test.ts` (추가)

**Interfaces:**
- Consumes: `angel_register` (Task 1), `parseStoryNumber`, `normalizePhone`, `publicView`, `privateView`, `MAX_PER_DEVICE` (Task 2), `getServiceSupabase`, `ActionResult`
- Produces:

```ts
export async function lookupStory(rawNumber: string): Promise<ActionResult<{ story: PublicStory; taken: boolean }>>;
export async function registerSponsor(rawNumber: string, name: string, rawPhone: string): Promise<ActionResult<MyStory>>;
export async function findMyStory(rawNumber: string, rawPhone: string): Promise<ActionResult<MyStory>>;
export async function markSent(rawNumber: string, rawPhone: string): Promise<ActionResult<MyStory>>;
export type MyStory = PrivateStory & { sentAt: string | null };
```

- 네 함수 모두 열린 행사(`is_open = true`)를 먼저 찾는다. 없으면 `"지금은 엔젤트리 기간이 아닙니다."`.
- DB를 만지는 부분은 `"use server"`가 아닌 내부 함수 `xxxIn(sb, eventId, …)`로 빼서 `lib/angel-server.ts`에 두고, 액션은 열린 행사를 찾아 그 함수를 부른다. 시험은 내부 함수를 닫힌 2031 행사에 대해 부른다(운영 화면에 시험 행사가 드러나지 않게).
- 오류 문구 (정확히 이 글자):
  - 번호를 못 읽음: `"후원번호를 확인해 주세요."`
  - 없는 번호: `"없는 후원번호입니다. 사연지의 번호를 다시 확인해 주세요."`
  - 이름이 비었음: `"이름을 입력해 주세요."`
  - 전화번호가 010 11자리가 아님: `"휴대폰 번호를 확인해 주세요."`
  - `taken`: `"이미 후원자가 정해진 사연입니다. 사연지를 들고 계시다면 행정실로 알려주세요."`
  - `limit`: `"한 전화번호로는 3건까지 맡을 수 있습니다. 더 맡으시려면 행정실로 알려주세요."`
  - 기기 한도: `"이 휴대폰에서는 3건까지 등록할 수 있습니다. 더 맡으시려면 행정실로 알려주세요."`
  - `findMyStory`·`markSent`에서 번호와 전화번호가 맞지 않음(없는 번호 포함): `"번호와 전화번호를 다시 확인해 주세요."`
- `lookupStory`는 `publicView`만 돌려준다. `taken`은 `registered_at`이 있는지.
- `registerSponsor`: httpOnly 쿠키 `angel_reg`(값은 등록 횟수, 60일, `sameSite: "lax"`, path `/angel`)가 `MAX_PER_DEVICE` 이상이면 거절. `'ok'`면 쿠키를 1 올리고 `privateView` + `sentAt`을 돌려준다. 같은 전화번호의 재등록(`'ok'`이지만 이미 등록돼 있던 경우)은 쿠키를 올리지 않는다.
- `markSent`: `sent_at`이 비어 있을 때만 `sent_at = now()`, `sent_via = '본인'`. 이미 완료된 건은 그대로 두고 현재 값을 돌려준다.

- [ ] **Step 1: 실패하는 시험 추가** (`tests/angel-db.test.ts`, 서비스 키 클라이언트 `svc` 사용)

```ts
it("lookupStoryIn 응답에 주소·이름·연락처가 없다", async () => {
  const r = await lookupStoryIn(svc, eventId, "1");
  expect(r.ok && r.data.taken).toBe(true);
  expect(JSON.stringify(r)).not.toMatch(/받는사람1|연락처1|우편번호1|주소1/);
});
it("findMyStoryIn 은 번호와 전화번호가 모두 맞아야 주소를 준다", async () => {
  expect((await findMyStoryIn(svc, eventId, "1", "010-0000-0001")).ok).toBe(true);
  const wrong = await findMyStoryIn(svc, eventId, "1", "01000000002");
  const none = await findMyStoryIn(svc, eventId, "999", "01000000001");
  expect(wrong).toEqual({ ok: false, error: "번호와 전화번호를 다시 확인해 주세요." });
  expect(none).toEqual(wrong);
});
it("markSentIn 은 한 번만 기록한다", async () => {
  const a = await markSentIn(svc, eventId, "1", "01000000001");
  const b = await markSentIn(svc, eventId, "1", "01000000001");
  expect(a.ok && b.ok && a.data.sentAt).toBe(b.ok && b.data.sentAt);
  expect((await markSentIn(svc, eventId, "1", "01000000002")).ok).toBe(false);
});
```

시험 사연의 `cells`는 `tests/unit/angel-fixtures.ts`의 `row()`로 넣는다.

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run tests/angel-db.test.ts` — Expected: 새 3건 FAIL
- [ ] **Step 3: `lib/angel-server.ts`와 `lib/actions/angel.ts` 구현.** cookies 사용법은 `node_modules/next/dist/docs/`에서 확인한다.
- [ ] **Step 4: 통과 확인** — Run: `npx vitest run tests/angel-db.test.ts && npm run typecheck` — Expected: PASS 11건
- [ ] **Step 5: 커밋**

```bash
git add lib/angel-server.ts lib/actions/angel.ts tests/angel-db.test.ts
git commit -m "엔젤트리: 후원자 조회·등록·발송 확인 액션"
```

---

### Task 5: 관리자용 서버 액션과 내려받기

**Files:**
- Create: `lib/actions/angel-admin.ts`, `app/api/angel-export/route.ts`
- Test: `tests/angel-db.test.ts` (추가)

**Interfaces:**
- Consumes: `readRosterFile`, `buildRosterWorkbook` (Task 3), `parseRoster`, `planRoster`, `RosterPlan`, `StoryRow` (Task 2), `getServerSupabase`, `getCurrentAdmin`
- Produces:

```ts
export type RosterPreview = Omit<RosterPlan, "upserts">;
export async function createEvent(year: number): Promise<ActionResult<{ id: string }>>;
export async function setEventOpen(eventId: string, open: boolean): Promise<ActionResult>;   // 열 때는 다른 행사를 먼저 닫는다
export async function wipeEvent(eventId: string): Promise<ActionResult>;                      // cells '[]', 후원자 이름·전화 null, headers '[]', wiped_at now
export async function previewRoster(eventId: string, form: FormData): Promise<ActionResult<RosterPreview>>;  // form 의 'file'
export async function applyRoster(eventId: string, form: FormData): Promise<ActionResult<RosterPreview>>;
export async function adminRegister(storyId: string, name: string, rawPhone: string): Promise<ActionResult>; // 전화번호는 적힌 그대로도 허용, registered_via '관리자'
export async function adminUnregister(storyId: string): Promise<ActionResult>;                // 후원자·등록·발송 값을 모두 null
export async function adminSetSent(storyId: string, sent: boolean): Promise<ActionResult>;    // sent_via '관리자'
// GET /api/angel-export?event=<uuid> — 관리자만. 파일 이름 angel-tree-<year>.xlsx
```

- 모든 함수는 `getCurrentAdmin()`이 없으면 `"로그인이 필요합니다."`. `app/api/export/route.ts`와 `lib/actions/rooms.ts`의 꼴을 따른다.
- `createEvent`: 연도는 2020~2100. 같은 연도가 있으면 `"이미 있는 연도입니다."`.
- `applyRoster`: 파일을 다시 읽어 `planRoster`를 돌리고, `upserts`를 `onConflict: "event_id,number"`로 한 번에 넣는다. 그다음 `missing` 번호들을 `missing_from_file = true`로, 행사의 `headers`를 새 제목 줄로 바꾼다. 지운 행사(`wiped_at` 있음)에 올리면 `wiped_at`을 비운다.
- `adminRegister`는 이미 등록된 줄이면 `"이미 후원자가 있는 사연입니다. 먼저 등록을 풀어 주세요."`.
- 올리는 파일 크기: 서버 액션의 본문 크기 제한을 Next 문서에서 확인하고, 5MB까지 받도록 `next.config.ts`를 맞춘다. 넘으면 `"파일이 너무 큽니다(5MB까지)."`.

- [ ] **Step 1: 실패하는 시험 추가.** 액션의 DB 부분도 `lib/angel-server.ts`의 `applyRosterIn(sb, eventId, year, grid, now)`로 빼서 관리자 세션 클라이언트(`admin`)로 시험한다.

```ts
it("다시 올려도 등록된 후원자가 남고, 파일에 없는 번호는 표시만 된다", async () => {
  const slip = { 후원자: "쪽지", 후원자연락처: "010-0000-0009" };
  const grid = [H, row("1", { 주소: "새주소" }), row("6", slip), row("7", slip), row("8", slip)];
  const r = await applyRosterIn(admin, eventId, 2031, grid, new Date());
  expect(r.ok && [r.data.added, r.data.changed, r.data.sponsorFromFile]).toEqual([3, 1, [6, 7, 8]]);
  expect(r.ok && r.data.missing).toEqual([2, 3, 4, 5]);
  const s1 = await story(1);
  expect([s1.sponsor_phone, s1.cells[col(H, "주소")], s1.missing_from_file]).toEqual(["01000000001", "새주소", false]);
  expect((await story(2)).missing_from_file).toBe(true);
  expect([(await story(6)).registered_via, (await story(6)).sponsor_phone]).toEqual(["파일", "01000000009"]);
});
it("파일로 들어온 건도 한 전화번호 3건에 들어간다", async () => {
  // 01000000009 는 파일로 6·7·8번을 맡았다. 4번은 비어 있다
  expect(await reg(4, "쪽지", "01000000009")).toBe("limit");
});
it("지우면 칸과 후원자 이름·전화가 사라지고 시각은 남는다", async () => {
  await wipeEventIn(admin, eventId);
  const s1 = await story(1);
  expect([s1.cells, s1.sponsor_name, s1.sponsor_phone]).toEqual([[], null, null]);
  expect(s1.registered_at).not.toBeNull();
});
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run tests/angel-db.test.ts` — Expected: 새 3건 FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — Run: `npx vitest run tests/angel-db.test.ts && npm run typecheck && npm run lint` — Expected: PASS 14건, 오류 없음
- [ ] **Step 5: 커밋**

```bash
git add lib/angel-server.ts lib/actions/angel-admin.ts app/api/angel-export/route.ts next.config.ts tests/angel-db.test.ts
git commit -m "엔젤트리: 명단 올리기, 관리자 처리, 엑셀 내려받기"
```

---

### Task 6: 후원자 화면 (`/angel`)

**Files:**
- Create: `app/angel/page.tsx`, `components/angel/AngelClient.tsx`
- Modify: `app/robots.ts` (`/angel` 수집 제외)

**Interfaces:**
- Consumes: `lookupStory`, `registerSponsor`, `findMyStory`, `markSent`, `MyStory`, `PublicStory` (Task 4)

화면은 스펙의 "후원자 화면" 그림과 설명 그대로다. 정해 둔 것:

- `page.tsx`(서버)는 열린 행사가 없으면 `지금은 엔젤트리 기간이 아닙니다.`만 보여준다. 매 요청마다 확인한다(정적 캐시 금지).
- `AngelClient`의 단계: `번호 넣기` → `확인하고 등록` → `주소 보기`. "내 사연 확인"은 번호와 전화번호를 받아 바로 `주소 보기`로 간다.
- 휴대폰 기준. 글자는 본문 18px 이상, 입력칸과 버튼 높이 52px 이상, 번호·전화 입력칸은 `inputMode="numeric"`, 전화는 `autoComplete="tel"`, 이름은 `autoComplete="name"`.
- `확인하고 등록` 화면은 번호를 가장 크게 보여주고, 버튼 바로 위에 `손에 든 사연지와 같은 내용인가요? 등록하면 직접 취소할 수 없습니다.`를 둔다. 선물 링크는 새 창으로 연다(`rel="noopener noreferrer"`). `http`로 시작하지 않는 링크 칸은 글자로만 보여준다.
- 이미 맡은 사연이면 이름·전화 입력칸과 버튼을 숨기고 Task 4의 `taken` 문구와 "내 사연 확인" 버튼을 보여준다.
- `주소 보기` 화면: 받는 분, 연락처, 우편번호, 주소, `주소 복사` 버튼(`(우편번호) 주소`를 복사), 선물 내용, `선물 보냈어요` 버튼. 누르면 `선물을 보내셨나요? 발송 완료로 기록합니다.`를 한 번 더 묻는다. 완료 뒤에는 버튼 대신 `M월 D일 발송 완료`를 `ok` 색으로 보여준다.
- 주소 화면 아래에 `이 화면을 캡처해 두시면 편합니다. 다시 보려면 후원번호와 전화번호로 '내 사연 확인'을 누르세요.`를 둔다.
- 액션이 처리 중일 때 버튼을 비활성으로 두고, 오류 문구는 `role="alert"`로 버튼 위에 보여준다. 모든 입력칸에 `<label>`을 붙인다.
- 기존 `btn` 클래스와 색 토큰을 쓴다.

- [ ] **Step 1: Next 문서에서 서버 액션을 클라이언트 컴포넌트에서 부르는 방법, 동적 렌더 지정 방법을 읽는다**
- [ ] **Step 2: `page.tsx`, `AngelClient.tsx` 구현, `robots.ts` 수정**
- [ ] **Step 3: 확인**

Run: `npm run typecheck && npm run lint && npm run build`
Expected: 오류 없음. 빌드 결과에서 `/angel`이 동적(ƒ)으로 표시된다.

- [ ] **Step 4: 화면 문구에 `watermarks-remover:clean-user-facing-text` 적용** (이 계획에 정확한 글자로 정해 둔 문구는 그대로 둔다)
- [ ] **Step 5: 커밋**

```bash
git add app/angel components/angel app/robots.ts
git commit -m "엔젤트리: 후원자 화면"
```

---

### Task 7: 관리자 화면

**Files:**
- Create: `app/admin/(protected)/angel/page.tsx`, `components/admin/AngelManager.tsx`
- Modify: `lib/use-realtime-refresh.ts`, `components/admin/AdminNav.tsx`

**Interfaces:**
- Consumes: Task 5의 액션 전부, `/api/angel-export`, `StoryRow`
- Produces: `useRealtimeRefresh(onChange: () => void, pollMs = 60_000, channel = "rooms-public")`. 세 번째 인자만 추가하며 기존 호출은 그대로 동작한다.

정해 둔 것:

- `AdminNav`의 `MENU`에서 `사용 통계` 앞에 `{ href: "/admin/angel", label: "엔젤트리" }`를 넣는다.
- `page.tsx`(서버)는 행사 목록과, `?event=`로 고른 행사(없으면 열린 행사, 그것도 없으면 가장 최근 연도)의 사연 전체를 번호 순으로 읽어 `AngelManager`에 넘긴다. Supabase는 한 번에 1000줄까지만 주므로 `range`로 끝까지 읽는다.
- `AngelManager`는 `useRealtimeRefresh(() => router.refresh(), 60_000, "angel-admin")`로 새로 읽는다.
- 화면 위: 행사 고르기, `새 행사 만들기`, `열기/닫기`, `명단 올리기`, `엑셀 내려받기`, `개인정보 지우기`. 그 아래 건수 `전체 n · 미등록 n · 등록·미발송 n · 발송 완료 n`.
- 행사가 열려 있으면 후원자용 주소 `/angel`을 복사 버튼과 함께 보여준다.
- 안내 한 줄: `실제 명단을 올리기 전에 '내 계정'에서 비밀번호를 바꿔 주세요.`
- 표: 고정 열 `번호, 상태, 후원자, 후원자 연락처, 등록, 발송`, 그 뒤로 올린 파일의 열 전부를 순서대로(제목이 `후원자`, `후원자연락처`, `발송날짜`인 열은 고정 열과 겹치므로 뺀다). 가로로 넘치면 표 안에서 가로 스크롤, 번호 열과 제목 줄은 고정. 상태는 색 점과 글자를 함께 쓴다. `파일에 없음`은 번호 옆 표시.
- 거르기: 상태 4가지 버튼, 번호·후원자 이름·전화 찾기 입력칸.
- 줄마다 하는 일: 미등록이면 `대신 등록`(이름·전화 입력 창). 등록이면 `발송 완료 처리`, `등록 풀기`. 발송 완료면 `완료 되돌리기`, `등록 풀기`. `등록 풀기`는 `37번 홍길동 님의 등록을 풉니다. 이 번호는 다시 비게 됩니다.`로 확인받는다.
- `명단 올리기`: 파일을 고르면 `previewRoster`를 부르고 `새로 추가 n건 · 내용 바뀜 n건 · 파일에 없는 번호 n건 · 파일에서 후원자가 들어가는 번호 n건 · 발송날짜만 있어 무시한 번호 n건`을 보여준다. 번호 목록은 20개까지 보여주고 나머지는 `외 n건`. `반영`을 누르면 같은 파일로 `applyRoster`를 부른다. 오류는 그 문구를 그대로 보여준다.
- `개인정보 지우기`: 첫 확인 `2026년 행사의 사연자 정보와 후원자 이름·전화번호를 모두 지웁니다. 되돌릴 수 없습니다. 먼저 엑셀을 내려받으셨나요?`, 두 번째는 연도를 직접 입력해야 버튼이 켜진다.
- 500줄 표시는 한 번에 그린다. 가상 스크롤은 넣지 않는다.

- [ ] **Step 1: `useRealtimeRefresh`에 `channel` 인자 추가, `AdminNav` 메뉴 추가**
- [ ] **Step 2: `page.tsx`, `AngelManager.tsx` 구현.** `RoomsManager.tsx`, `DepartmentsManager.tsx`의 구성과 클래스를 따른다.
- [ ] **Step 3: 확인**

Run: `npm run typecheck && npm run lint && npm test && npm run build`
Expected: 오류 없음, 기존 시험 포함 전부 PASS

- [ ] **Step 4: 화면 문구에 `watermarks-remover:clean-user-facing-text` 적용** (정확한 글자로 정해 둔 문구는 그대로)
- [ ] **Step 5: 커밋**

```bash
git add "app/admin/(protected)/angel" components/admin/AngelManager.tsx components/admin/AdminNav.tsx lib/use-realtime-refresh.ts
git commit -m "엔젤트리: 관리자 화면"
```

---

### Task 8: 직접 돌려 보기, 관리자 계정, 시연

**Files:**
- Modify: `scripts/create-admins.ts` (비밀번호 최소 길이)
- Modify: `lib/actions/auth.ts` (비밀번호 변경의 최소 길이가 있다면 그대로 둔다. 바꾸지 않는다)

- [ ] **Step 1: 지어낸 명단으로 끝까지 돌려 보기**

`npm run dev`로 띄우고, 지어낸 5줄짜리 엑셀을 스크래치 폴더에 만들어 다음을 브라우저(휴대폰 폭 390px)로 확인한다.

| 해보는 일 | 기대 |
|---|---|
| 관리자 로그인 → 2031 행사 만들기 → 파일 올리기 → 열기 | 표에 5줄, 건수 `미등록 5` |
| `/angel`에서 1번 조회 | 사연·선물만 보이고 주소는 없다. 네트워크 응답에도 없다 |
| 이름·전화 넣고 등록 | 주소가 보이고, 관리자 표가 새로고침 없이 `등록·미발송`으로 바뀐다 |
| 다른 전화번호로 1번 등록 | "이미 후원자가 정해진 사연입니다…" |
| 내 사연 확인 → 선물 보냈어요 | 관리자 표가 `발송 완료`로 바뀐다 |
| 엑셀 내려받기 → 그대로 다시 올리기 | 미리보기가 전부 0건 |
| 행사 닫기 | `/angel`에 "지금은 엔젤트리 기간이 아닙니다." |
| 개인정보 지우기 | 표의 칸이 비고 건수는 남는다 |

끝나면 2031 행사를 지운다. 안 되는 것이 있으면 고치고 해당 태스크의 시험을 보탠다.

- [ ] **Step 2: 관리자 비밀번호** (사용자 확인 후 실행)

관리자 계정은 장소예약과 같은 기존 계정을 쓴다. 저장소가 공개이므로 계정 이름과 비밀번호 값은 여기에 적지 않는다. 비밀번호를 무엇으로 둘지는 사용자가 정한다(최종 검토 C-1 참고: 짐작되는 비밀번호면 명단 전체가 읽힌다).

1. `scripts/create-admins.ts`의 `password.length < 8`을 `< 4`로, 안내 문구의 `8자`를 `4자`로 바꾼다.
2. Supabase 대시보드 Authentication 설정의 최소 비밀번호 길이를 확인한다. 4보다 크면 사용자에게 4로 낮춰 달라고 한다(대시보드는 사용자가 직접).
3. 실행 시점을 사용자에게 확인한 뒤, 사용자가 `.env.local`의 관리자 비밀번호 값을 바꾸고 `npx tsx scripts/create-admins.ts --reset-password`를 돌린다.
4. 바꾼 비밀번호로 로그인되는지 확인한다.

- [ ] **Step 3: 커밋**

```bash
git add scripts/create-admins.ts
git commit -m "관리자 계정: 비밀번호 최소 길이 4자"
```

- [ ] **Step 4: 2026년 시트로 시연** (사용자와 함께)

사용자가 구글 시트에서 엑셀로 내려받아 관리자 화면에 올린다(2026 행사). 사용자가 `/angel`에서 1번을 넣고 이름·전화번호를 등록하면 1번의 받는 분 이름과 주소가 나오는지, 관리자 표가 바로 바뀌는지 함께 본다. 실제 제목 줄이나 칸 모양 때문에 어긋나는 것이 있으면 `lib/angel.ts`의 규칙과 시험을 고친다.

- [ ] **Step 5: 운영 반영** (사용자 확인 후)

`main`에 합치고 push 한다. 배포 뒤 운영 주소의 `/angel`과 `/admin/angel`이 열리는지 확인한다.
