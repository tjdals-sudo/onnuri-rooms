import { beforeEach, expect, test, vi } from "vitest";

// 입력 검사가 DB·쿠키보다 먼저인지 본다: 둘 다 부르면 시험이 실패한다
vi.mock("@/lib/supabase/server", () => ({
  getServiceSupabase: () => { throw new Error("DB 를 부르면 안 된다"); },
  // 관리자 액션은 guard 가 세션 클라이언트를 먼저 만든다. 만드는 것은 괜찮고 쓰면 실패
  getServerSupabase: async () => new Proxy({}, { get: (_, k) => { if (k === "then") return undefined; throw new Error("DB 를 부르면 안 된다"); } }),
  getCurrentAdmin: async () => ({ id: "admin" }),
}));
vi.mock("next/headers", () => ({ cookies: () => { throw new Error("쿠키를 읽으면 안 된다"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { findMyStory, lookupStory, markSent, registerSponsor } = await import("@/lib/actions/angel");
const { adminRegister } = await import("@/lib/actions/angel-admin");

const BAD_NUMBER = { ok: false, error: "후원번호를 확인해 주세요." };
const MISMATCH = { ok: false, error: "번호와 전화번호를 다시 확인해 주세요." };
const long = "1" + " ".repeat(100_000) + "x";
const id = "00000000-0000-4000-8000-000000000000";
const any = (v: unknown) => v as string;

beforeEach(() => vi.clearAllMocks());

test("lookupStory: 글자가 아니거나 20자가 넘는 번호", async () => {
  for (const v of [37, null, ["37"], { a: 1 }, long, "1".repeat(21)]) expect(await lookupStory(any(v))).toEqual(BAD_NUMBER);
});
test("registerSponsor: 번호·이름·전화 검사", async () => {
  expect(await registerSponsor(any(1), 1, "가", "01012345678")).toEqual(BAD_NUMBER);
  expect(await registerSponsor(long, 1, "가", "01012345678")).toEqual(BAD_NUMBER);
  for (const e of ["1", null, 0, -1, 1.5, NaN]) expect(await registerSponsor("1", e as never, "가", "01012345678")).toEqual(BAD_NUMBER);
  for (const n of [null, 3, ["가"], "가".repeat(41), "  "]) {
    expect(await registerSponsor("1", 1, any(n), "01012345678")).toEqual({ ok: false, error: "이름을 입력해 주세요." });
  }
  for (const p of [null, 1012345678, ["01012345678"], "0".repeat(31)]) {
    expect(await registerSponsor("1", 1, "가", any(p))).toEqual({ ok: false, error: "휴대폰 번호를 확인해 주세요." });
  }
});
test("findMyStory·markSent: 이상한 입력은 같은 문구", async () => {
  for (const [n, p] of [[37, "01012345678"], ["37", 1012345678], [long, "01012345678"], ["37", "0".repeat(31)], [null, null]]) {
    expect(await findMyStory(any(n), any(p))).toEqual(MISMATCH);
    expect(await markSent(any(n), any(p))).toEqual(MISMATCH);
  }
});
test("adminRegister: 이름·전화가 글자가 아니면 안내 문구", async () => {
  expect(await adminRegister(id, any(null), "01012345678")).toEqual({ ok: false, error: "이름을 입력해 주세요." });
  expect(await adminRegister(id, "가", any({ a: 1 }))).toEqual({ ok: false, error: "전화번호를 입력해 주세요." });
  expect(await adminRegister(any([id]), "가", "01012345678")).toEqual({ ok: false, error: "잘못된 요청입니다." });
});
