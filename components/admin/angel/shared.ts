import type { StoryRow } from "@/lib/angel";
import type { ActionResult } from "@/lib/types";

export type AdminStory = StoryRow & { id: string };
export interface AngelEvent { id: string; year: number; is_open: boolean; headers: string[] | null; wiped_at: string | null; number_prefix: string }

export const FAIL = "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.";

/** 서버 액션 호출이 예외로 끝나도 안내 문구로 돌려준다 */
export async function safe<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch {
    return { ok: false, error: FAIL } as ActionResult<T>;
  }
}

export type Status = "none" | "registered" | "sent";
export const statusOf = (s: AdminStory): Status => (s.sent_at ? "sent" : s.registered_at ? "registered" : "none");
export const STATUS_LABEL: Record<Status, string> = { none: "미등록", registered: "등록·미발송", sent: "발송 완료" };
