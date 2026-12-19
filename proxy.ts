import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { angelAllowedPath, isAngelOnly } from "@/lib/admin-role";

/**
 * /admin 하위 보호: 세션 쿠키를 갱신하고, 로그인 안 된 요청은 /admin/login 으로 보낸다.
 * (Next.js 16: middleware → proxy)
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isLogin = pathname === "/admin/login";

  if (!user && !isLogin) {
    const url = request.nextUrl.clone();
    url.pathname = "/admin/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  // 엔젤트리 전용 계정은 엔젤트리·내 계정만. user_metadata 는 본인이 바꿀 수 있는 값이라 화면 이동에만 쓴다.
  // 실제 권한은 DB RLS(is_admin / is_angel_admin)가 막는다.
  const angelOnly = isAngelOnly(user?.user_metadata?.login_id);
  if (user && (isLogin || (angelOnly && !angelAllowedPath(pathname)))) {
    const url = request.nextUrl.clone();
    url.pathname = angelOnly ? "/admin/angel" : "/admin";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/admin/:path*"],
};
