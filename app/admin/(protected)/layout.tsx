import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import AdminNav from "@/components/admin/AdminNav";
import PasswordForm from "@/components/admin/PasswordForm";
import SyncBanner from "@/components/admin/SyncBanner";
import { logout } from "@/lib/actions/auth";
import { isSheetsConfigured } from "@/lib/sheets";
import { getCurrentAdmin, getServerSupabase } from "@/lib/supabase/server";
import type { SheetSyncStatus } from "@/lib/types";

export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/admin/login");

  // 첫 로그인: 비밀번호를 바꾸기 전에는 이 화면만 (DB 도 그동안 본인 계정 줄 말고는 막는다)
  if (admin.mustChangePassword) {
    return (
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-10">
        <h1 className="mb-2 text-2xl font-bold">비밀번호를 바꿔 주세요</h1>
        <p className="mb-4 text-base">처음 로그인하셨습니다. 새 비밀번호를 정해야 사용할 수 있습니다.</p>
        <div className="card p-5">
          <p className="mb-4 text-base">
            로그인 아이디: <strong>{admin.loginId}</strong>
          </p>
          <PasswordForm />
        </div>
        <form action={logout} className="mt-4">
          <button type="submit" className="btn btn-sm">
            로그아웃
          </button>
        </form>
      </main>
    );
  }

  let statuses: SheetSyncStatus[] = [];
  if (!admin.angelOnly) {
    const supabase = await getServerSupabase();
    const { data } = await supabase.from("sheet_sync_status").select("*").eq("status", "error");
    statuses = (data ?? []) as SheetSyncStatus[];
  }

  return (
    <div className="flex min-h-screen flex-col">
      <AdminNav loginId={admin.loginId} angelOnly={admin.angelOnly} />
      {!admin.angelOnly && <SyncBanner errors={statuses} configured={isSheetsConfigured()} />}
      <main className="mx-auto w-full max-w-[1500px] flex-1 px-4 py-5">{children}</main>
    </div>
  );
}
