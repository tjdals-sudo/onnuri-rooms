"use server";
import { cookies } from "next/headers";
import { isText, type PublicStory } from "@/lib/angel";
import { findMyStoryIn, lookupStoryIn, markSentIn, registerSponsorIn, type MyStory } from "@/lib/angel-server";
import { getServiceSupabase } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";

// "use server" 파일은 함수만 내보낼 수 있다. 타입은 lib/angel-server.ts 에서 가져다 쓴다.
const COOKIE = "angel_reg";

/** 열린 행사 찾기. 없으면 안내 문구 */
async function open(): Promise<{ sb: ReturnType<typeof getServiceSupabase>; id: string } | null> {
  const sb = getServiceSupabase();
  const { data, error } = await sb.from("angel_events").select("id").eq("is_open", true).maybeSingle();
  if (error) throw error;
  return data ? { sb, id: data.id } : null;
}
const CLOSED = { ok: false, error: "지금은 엔젤트리 기간이 아닙니다." } as const;
// 인자는 누구나 아무 값으로 보낼 수 있어 DB·쿠키보다 먼저 타입과 길이를 본다
const fail = (error: string) => ({ ok: false, error }) as const;
const BAD_NUMBER = fail("후원번호를 확인해 주세요.");
const MISMATCH = fail("번호와 전화번호를 다시 확인해 주세요.");
const NUMBER_MAX = 20; // 번호 앞자리(최대 6자리) + 번호 + 여유
const PHONE_MAX = 30;

export async function lookupStory(rawNumber: string): Promise<ActionResult<{ story: PublicStory; taken: boolean }>> {
  if (!isText(rawNumber, NUMBER_MAX)) return BAD_NUMBER;
  const ev = await open();
  return ev ? lookupStoryIn(ev.sb, ev.id, rawNumber) : CLOSED;
}

export async function registerSponsor(rawNumber: string, expected: number, name: string, rawPhone: string): Promise<ActionResult<MyStory>> {
  if (!isText(rawNumber, NUMBER_MAX)) return BAD_NUMBER;
  if (!Number.isSafeInteger(expected) || expected < 1) return BAD_NUMBER;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 40) return fail("이름을 입력해 주세요.");
  if (!isText(rawPhone, PHONE_MAX)) return fail("휴대폰 번호를 확인해 주세요.");
  const ev = await open();
  if (!ev) return CLOSED;
  const jar = await cookies();
  const count = Number(jar.get(COOKIE)?.value) || 0;
  const r = await registerSponsorIn(ev.sb, ev.id, rawNumber, expected, name, rawPhone, count);
  if (!r.ok) return r;
  if (!r.data.repeat) {
    jar.set(COOKIE, String(count + 1), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/angel", maxAge: 60 * 60 * 24 * 60 });
  }
  return { ok: true, data: r.data.story };
}

export async function findMyStory(rawNumber: string, rawPhone: string): Promise<ActionResult<MyStory>> {
  if (!isText(rawNumber, NUMBER_MAX) || !isText(rawPhone, PHONE_MAX)) return MISMATCH;
  const ev = await open();
  return ev ? findMyStoryIn(ev.sb, ev.id, rawNumber, rawPhone) : CLOSED;
}

export async function markSent(rawNumber: string, rawPhone: string): Promise<ActionResult<MyStory>> {
  if (!isText(rawNumber, NUMBER_MAX) || !isText(rawPhone, PHONE_MAX)) return MISMATCH;
  const ev = await open();
  return ev ? markSentIn(ev.sb, ev.id, rawNumber, rawPhone) : CLOSED;
}
