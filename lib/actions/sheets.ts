"use server";
import { revalidatePath } from "next/cache";
import { syncNextgenSheet, type NextgenSyncResult } from "@/lib/nextgen-sheet";
import { getCurrentAdmin, getServiceSupabase } from "@/lib/supabase/server";
import { isSheetsConfigured, syncAuditTab, syncMonths } from "@/lib/sheets";
import { addMonthsToKey, toMonthKey } from "@/lib/time";
import type { ActionResult } from "@/lib/types";

/** 관리자 버튼: 지난달·이번달·다음달 + 변경이력 탭을 DB 기준으로 다시 쓴다 */
export async function resyncSheets(): Promise<ActionResult<{ synced: string[] }>> {
  const admin = await getCurrentAdmin();
  if (!admin) return { ok: false, error: "로그인이 필요합니다." };
  // 서버 키로 도는 작업이라 RLS 가 막아 주지 않는다: 장소 예약 관리자만
  if (admin.angelOnly || admin.mustChangePassword) return { ok: false, error: "장소 예약 관리자만 할 수 있습니다." };
  if (!isSheetsConfigured()) return { ok: false, error: "Google 스프레드시트 환경변수가 설정되지 않았습니다." };
  const cur = toMonthKey(new Date());
  const months = [addMonthsToKey(cur, -1), cur, addMonthsToKey(cur, 1)];
  const results = await syncMonths(months);
  const audit = await syncAuditTab();
  const failed = [...results.filter((r) => !r.ok), ...(audit.ok ? [] : [audit])];
  if (failed.length > 0) return { ok: false, error: failed.map((f) => `${f.target}: ${f.error}`).join(" / ") };
  return { ok: true, data: { synced: [...months, "변경이력"] } };
}

/** 관리자 버튼 '차세대 시트 지금 반영' (매일 새벽에도 자동으로 돈다) */
export async function syncNextgenNow(): Promise<ActionResult<NextgenSyncResult>> {
  const admin = await getCurrentAdmin();
  if (!admin) return { ok: false, error: "로그인이 필요합니다." };
  // 서버 키로 도는 작업이라 RLS 가 막아 주지 않는다: 장소 예약 관리자만
  if (admin.angelOnly || admin.mustChangePassword) return { ok: false, error: "장소 예약 관리자만 할 수 있습니다." };
  try {
    const data = await syncNextgenSheet(getServiceSupabase());
    revalidatePath("/admin");
    revalidatePath("/");
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
