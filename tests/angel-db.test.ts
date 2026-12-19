/**
 * 엔젤트리 DB 통합 테스트 (원격 Supabase). 시험 행사는 1900년, 닫힌 상태로 만들고 끝나면 지운다.
 * SUPABASE_SECRET_KEY 가 없으면 건너뛴다.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { col } from "@/lib/angel";
import { applyRosterIn, planRosterIn, writeRosterPlanIn, findMyStoryIn, lookupStoryIn, markSentIn, registerSponsorIn, setSentIn, wipeEventIn } from "@/lib/angel-server";
import { H, row } from "./unit/angel-fixtures";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const secret = process.env.SUPABASE_SECRET_KEY;
const loginId = process.env.TEST_ADMIN_LOGIN_ID;
const password = process.env.TEST_ADMIN_PASSWORD;
const domain = process.env.ADMIN_ID_DOMAIN || "onnuri-incheon.local";
const enabled = Boolean(url && anonKey && secret && loginId && password);
const opts = { auth: { persistSession: false, autoRefreshToken: false } };

describe.skipIf(!enabled)("엔젤트리 DB", () => {
  let svc: SupabaseClient;
  let anon: SupabaseClient;
  let admin: SupabaseClient; // 관리자 로그인 세션 (RLS 적용)
  let eventId: string;

  const cleanup = async () => {
    await svc.from("angel_events").delete().eq("year", 1900);
  };
  const reg = async (number: number, name: string, phone: string) => {
    const { data, error } = await svc.rpc("angel_register", { p_event: eventId, p_number: number, p_name: name, p_phone: phone });
    if (error) throw error;
    return data as string;
  };
  const story = async (number: number) => {
    const { data, error } = await svc.from("angel_stories").select("*").eq("event_id", eventId).eq("number", number).single();
    if (error) throw error;
    return data;
  };

  beforeAll(async () => {
    svc = createClient(url!, secret!, opts);
    anon = createClient(url!, anonKey!, opts);
    admin = createClient(url!, anonKey!, opts);
    const login = await admin.auth.signInWithPassword({ email: `${loginId}@${domain}`, password: password! });
    if (login.error) throw login.error;
    await cleanup();
    const ev = await svc.from("angel_events").insert({ year: 1900, is_open: false, headers: H }).select("id").single();
    if (ev.error) throw ev.error;
    eventId = ev.data.id;
    const ins = await svc.from("angel_stories").insert([1, 2, 3, 4, 5].map((number) => ({ event_id: eventId, number, cells: row(String(number)) })));
    if (ins.error) throw ins.error;
  });

  afterAll(async () => {
    await cleanup();
    await admin.auth.signOut();
  });

  it("로그인하지 않으면 사연을 읽지 못한다", async () => {
    const { data } = await anon.from("angel_stories").select("id").eq("event_id", eventId);
    expect(data).toEqual([]);
    const all = await svc.from("angel_stories").select("id").eq("event_id", eventId);
    expect(all.data).toHaveLength(5); // 줄이 있는데도 anon 에는 안 보인다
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
    expect(a.ok && a.data.sentAt).toBeTruthy();
    expect(b.ok).toBe(true);
    expect(a.ok && b.ok && a.data.sentAt).toBe(b.ok && b.data.sentAt);
    expect(await markSentIn(svc, eventId, "1", "01000000002")).toEqual({ ok: false, error: "번호와 전화번호를 다시 확인해 주세요." });
  });
  it("기기 한도에 닿아도 같은 전화번호의 재등록은 주소를 보여 주고, 새 등록은 거절된다", async () => {
    const again = await registerSponsorIn(svc, eventId, "1", 1, "가", "01000000001", 3);
    expect(again.ok && again.data.repeat).toBe(true);
    const other = await registerSponsorIn(svc, eventId, "1", 1, "나", "01000000002", 3);
    expect(other).toEqual({ ok: false, error: "이 휴대폰에서는 3건까지 등록할 수 있습니다. 더 맡으시려면 행정실로 알려주세요." });
  });
  it("다시 올려도 등록된 후원자가 남고, 파일에 없는 번호는 표시만 된다", async () => {
    const slip = { 후원자: "쪽지", 후원자연락처: "010-0000-0009" };
    const grid = [H, row("1", { 주소: "새주소" }), row("6", slip), row("7", slip), row("8", slip)];
    const r = await applyRosterIn(admin, eventId, 1900, grid, new Date());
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
  it("읽은 뒤 웹에서 등록된 후원자는 다시 올리기로 지워지거나 바뀌지 않는다", async () => {
    // 4번은 비어 있다. 파일은 4번에 다른 후원자를 싣고 있다
    const file = { 주소: "4번새주소", 후원자: "파일쪽지", 후원자연락처: "010-0000-0030" };
    const p = await planRosterIn(admin, eventId, 1900, [H, row("4", file)], new Date());
    expect(p.ok && p.data.sponsorFromFile).toEqual([4]);
    expect(await reg(4, "웹후원자", "01000000020")).toBe("ok"); // 읽은 뒤, 쓰기 전에 등록
    if (!p.ok) throw new Error(p.error);
    await writeRosterPlanIn(admin, eventId, p.data.headers, p.data);
    const s4 = await story(4);
    expect([s4.sponsor_name, s4.sponsor_phone, s4.registered_via]).toEqual(["웹후원자", "01000000020", "본인"]);
    expect(s4.cells[col(H, "주소")]).toBe("4번새주소");
  });
  it("열 구성이 다른 파일을 다시 올리면 미리보기와 반영 모두 거절하고 쓰지 않는다", async () => {
    const H2 = [...H].reverse();
    const grid = [H2, row("1", { 주소: "뒤집힌주소" }).reverse()];
    const msg = { ok: false, error: "제목 줄(열 구성)이 처음 올린 명단과 다릅니다. 열을 그대로 두고 올려 주세요." };
    const before = (await story(1)).cells;
    expect(await planRosterIn(admin, eventId, 1900, grid, new Date())).toEqual(msg);
    expect(await applyRosterIn(admin, eventId, 1900, grid, new Date())).toEqual(msg);
    expect((await story(1)).cells).toEqual(before);
    const ev = await svc.from("angel_events").select("headers").eq("id", eventId).single();
    expect(ev.data?.headers).toEqual(H);
  });
  it("관리자 발송 완료 처리는 등록·미발송 줄에만, 되돌리기는 보낸 줄에만", async () => {
    const ins = await svc.from("angel_stories").insert({ event_id: eventId, number: 9, cells: row("9") });
    if (ins.error) throw ins.error;
    const [s2, s9] = [await story(2), await story(9)];
    expect(s2.sent_at).toBeNull();
    expect(await setSentIn(admin, s2.id, true)).toEqual({ ok: true, data: undefined });
    expect((await story(2)).sent_via).toBe("관리자");
    const already = { ok: false, error: "등록되지 않았거나 이미 발송 완료된 사연입니다. 새로고침해 주세요." };
    expect(await setSentIn(admin, s2.id, true)).toEqual(already);
    expect(await setSentIn(admin, s9.id, true)).toEqual(already);
    expect(await setSentIn(admin, s9.id, false)).toEqual({ ok: false, error: "발송 완료된 사연이 아닙니다. 새로고침해 주세요." });
    expect((await story(9)).sent_at).toBeNull();
    expect(await setSentIn(admin, s2.id, false)).toEqual({ ok: true, data: undefined });
    expect([(await story(2)).sent_at, (await story(2)).registered_at]).toEqual([null, s2.registered_at]);
  });
  it("번호 앞자리가 있으면 앞자리+번호만 통하고, 번호만 넣으면 없는 번호와 같다", async () => {
    const set = await svc.from("angel_events").update({ number_prefix: "9686" }).eq("id", eventId);
    expect(set.error).toBeNull();
    try {
      expect(await lookupStoryIn(svc, eventId, "1")).toEqual({ ok: false, error: "없는 후원번호입니다. 사연지의 번호를 다시 확인해 주세요." });
      const hit = await lookupStoryIn(svc, eventId, "96861");
      expect(hit.ok && hit.data.story.number).toBe(1);
      const mismatch = { ok: false, error: "번호와 전화번호를 다시 확인해 주세요." };
      expect(await findMyStoryIn(svc, eventId, "1", "01000000001")).toEqual(mismatch);
      const mine = await findMyStoryIn(svc, eventId, "96861", "01000000001");
      expect(mine.ok && mine.data.number).toBe(1);
      expect(await markSentIn(svc, eventId, "1", "01000000001")).toEqual(mismatch);
      expect((await registerSponsorIn(svc, eventId, "5", 5, "가", "01000000009")).ok).toBe(false);
      // 확인 화면 뒤 앞자리가 바뀌어 입력이 다른 번호가 되면(96861 이 1번이 아닌 경우) 등록하지 않는다
      const before = await story(5);
      expect(await registerSponsorIn(svc, eventId, "96865", 1, "마", "01000000050")).toEqual({ ok: false, error: "번호를 다시 확인해 주세요." });
      expect((await story(5)).sponsor_phone).toBe(before.sponsor_phone);
      expect(before.sponsor_phone).not.toBe("01000000050");
      const okReg = await registerSponsorIn(svc, eventId, "96861", 1, "가", "01000000001");
      expect(okReg.ok && okReg.data.story.number).toBe(1);
      const bad = await svc.from("angel_events").update({ number_prefix: "12345a" }).eq("id", eventId);
      expect(bad.error).not.toBeNull();
    } finally {
      await svc.from("angel_events").update({ number_prefix: "" }).eq("id", eventId);
    }
  });
  it("지우면 칸과 후원자 이름·전화가 사라지고 시각은 남고, 행사는 닫힌다", async () => {
    await wipeEventIn(admin, eventId);
    const s1 = await story(1);
    expect([s1.cells, s1.sponsor_name, s1.sponsor_phone]).toEqual([[], null, null]);
    expect(s1.registered_at).not.toBeNull();
    const ev = await svc.from("angel_events").select("is_open, wiped_at, headers").eq("id", eventId).single();
    expect([ev.data?.is_open, ev.data?.wiped_at !== null, ev.data?.headers]).toEqual([false, true, []]);
  });
  it("지운 행사에는 열 구성이 다른 명단도 올릴 수 있고 제목이 바뀐다", async () => {
    const H2 = [...H].reverse();
    const r = await applyRosterIn(admin, eventId, 1900, [H2, row("1").reverse()], new Date());
    expect(r.ok).toBe(true);
    const ev = await svc.from("angel_events").select("headers, wiped_at").eq("id", eventId).single();
    expect([ev.data?.headers, ev.data?.wiped_at]).toEqual([H2, null]);
    expect((await story(1)).cells).toEqual(row("1").reverse());
  });
});

// 엔젤트리 전용 시험 계정 angel99 (실행할 때마다 만들고 지운다). angel1~3·admin* 은 건드리지 않는다
describe.skipIf(!enabled)("엔젤트리 전용 계정 RLS", () => {
  const testId = "angel99";
  const email = `${testId}@${domain}`;
  let svc: SupabaseClient;
  let angel: SupabaseClient;
  let userId: string;
  let eventId: string;

  const cleanup = async () => {
    await svc.from("angel_events").delete().eq("year", 1901);
    const { data, error } = await svc.auth.admin.listUsers({ perPage: 1000 });
    if (error) throw error;
    const u = data.users.find((x) => x.email?.toLowerCase() === email);
    if (u) {
      await svc.from("admins").delete().eq("user_id", u.id);
      const del = await svc.auth.admin.deleteUser(u.id);
      if (del.error) throw del.error;
    }
  };

  beforeAll(async () => {
    svc = createClient(url!, secret!, opts);
    angel = createClient(url!, anonKey!, opts);
    await cleanup();
    const pw = `${crypto.randomUUID()}${crypto.randomUUID()}`;
    const created = await svc.auth.admin.createUser({ email, password: pw, email_confirm: true, user_metadata: { login_id: testId } });
    if (created.error) throw created.error;
    userId = created.data.user.id;
    const up = await svc.from("admins").insert({ user_id: userId, login_id: testId, display_name: testId, must_change_password: true });
    if (up.error) throw up.error;
    const ev = await svc.from("angel_events").insert({ year: 1901, is_open: false, headers: H }).select("id").single();
    if (ev.error) throw ev.error;
    eventId = ev.data.id;
    const ins = await svc.from("angel_stories").insert({ event_id: eventId, number: 1, cells: row("1") });
    if (ins.error) throw ins.error;
    const login = await angel.auth.signInWithPassword({ email, password: pw });
    if (login.error) throw login.error;
  });

  afterAll(async () => {
    await angel.auth.signOut();
    await cleanup();
  });

  const cannotWriteRooms = async () => {
    const room = await svc.from("rooms").select("id, note").limit(1).single();
    if (room.error) throw room.error;
    // 같은 값으로 고쳐 본다: 정책이 뚫려 있어도 내용은 그대로
    const upd = await angel.from("rooms").update({ note: room.data.note }).eq("id", room.data.id).select("id");
    expect(upd.data ?? []).toEqual([]);
    const ins = await angel.from("rooms").insert({ floor: "B1", name: "[TEST] angel99", seating_type: "의자" });
    expect(ins.error).not.toBeNull();
  };

  it("비밀번호를 바꾸기 전: 본인 계정 줄만 읽고 나머지는 못 한다", async () => {
    const own = await angel.from("admins").select("login_id, must_change_password").eq("user_id", userId);
    expect(own.data).toEqual([{ login_id: testId, must_change_password: true }]);
    const others = await angel.from("admins").select("login_id").neq("user_id", userId);
    expect(others.data).toEqual([]);
    expect((await angel.from("angel_events").select("id").eq("id", eventId)).data).toEqual([]);
    expect((await angel.from("angel_stories").select("id").eq("event_id", eventId)).data).toEqual([]);
    expect((await angel.from("audit_logs").select("id").limit(1)).data).toEqual([]);
    expect((await angel.from("login_logs").select("id").limit(1)).data).toEqual([]);
    await cannotWriteRooms();
    const room = await svc.from("rooms").select("id").limit(1).single();
    const res = await angel.from("reservations").insert({
      room_id: room.data!.id, title: "[TEST] angel99", start_at: "2031-01-01T10:00:00+09:00", end_at: "2031-01-01T11:00:00+09:00",
    });
    expect(res.error).not.toBeNull();
    expect((await angel.from("reservations").select("id").limit(1)).data).toEqual([]);
    // 본인 표시를 스스로 끌 수 없다 (서버 키로 다시 읽어 확인)
    await angel.from("admins").update({ must_change_password: false }).eq("user_id", userId);
    const flag = await svc.from("admins").select("must_change_password").eq("user_id", userId).single();
    expect(flag.data?.must_change_password).toBe(true);
  });

  it("비밀번호를 바꾼 뒤: 엔젤트리는 읽고, 장소 예약 쪽은 여전히 못 한다", async () => {
    const off = await svc.from("admins").update({ must_change_password: false }).eq("user_id", userId);
    if (off.error) throw off.error;
    expect((await angel.from("angel_stories").select("number").eq("event_id", eventId)).data).toEqual([{ number: 1 }]);
    expect((await angel.from("angel_events").select("year").eq("id", eventId)).data).toEqual([{ year: 1901 }]);
    expect((await angel.from("admins").select("login_id").neq("user_id", userId)).data).toEqual([]);
    expect((await angel.from("audit_logs").select("id").limit(1)).data).toEqual([]);
    expect((await angel.from("login_logs").select("id").limit(1)).data).toEqual([]);
    await cannotWriteRooms();
  });
});
