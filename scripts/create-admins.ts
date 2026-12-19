/**
 * 관리자 계정(admin1, admin2, …)과 엔젤트리 전용 계정(angel1, …) 생성 스크립트
 *   npx tsx scripts/create-admins.ts
 * - .env.local 의 ADMIN{번호}_PASSWORD 로 비밀번호 설정 (ADMIN1_PASSWORD, ADMIN4_PASSWORD … 있는 번호만, 최대 99)
 * - ANGEL{번호}_PASSWORD 는 angel{번호} 계정. 처음 비밀번호라 첫 로그인 때 웹이 바꾸게 한다(must_change_password)
 * - 이미 있는 계정은 비밀번호를 덮어쓰지 않고 건너뜀 (--reset-password 를 붙이면 재설정)
 * - 내부 이메일은 `${login_id}@${ADMIN_ID_DOMAIN}` 형식 (화면에는 아이디만 보임)
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env.local" });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
const domain = process.env.ADMIN_ID_DOMAIN || "onnuri-incheon.local";
const reset = process.argv.includes("--reset-password");

if (!url || !secret) {
  console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SECRET_KEY 가 .env.local 에 필요합니다.");
  process.exit(1);
}

const admin = createClient(url, secret, { auth: { autoRefreshToken: false, persistSession: false } });

async function main() {
  const { data: list, error: listErr } = await admin.auth.admin.listUsers({ perPage: 200 });
  if (listErr) throw listErr;

  // admin 은 8자 이상, angel 은 첫 로그인 때 바꾸므로 처음 비밀번호 4자 이상
  const kinds = [
    { prefix: "admin", env: "ADMIN", min: 8, mustChange: false },
    { prefix: "angel", env: "ANGEL", min: 4, mustChange: true },
  ];
  let any = false;
  for (const kind of kinds) {
    // .env.local 에 ADMIN{n}_PASSWORD 가 있는 번호만 (예: ADMIN4_PASSWORD 를 추가하면 admin4 생성)
    const re = new RegExp(`^${kind.env}([1-9][0-9]?)_PASSWORD$`);
    const numbers = Object.keys(process.env)
      .map((k) => k.match(re)?.[1])
      .filter((n): n is string => Boolean(n))
      .map(Number)
      .sort((a, b) => a - b);
    if (numbers.length > 0) any = true;

    for (const n of numbers) {
      const loginId = `${kind.prefix}${n}`;
      const email = `${loginId}@${domain}`;
      const password = process.env[`${kind.env}${n}_PASSWORD`];
      if (!password || password.length < kind.min) {
        console.error(`${kind.env}${n}_PASSWORD 가 비어 있거나 ${kind.min}자 미만입니다. 건너뜁니다.`);
        continue;
      }
      let user = list.users.find((u) => u.email?.toLowerCase() === email);
      let fresh = reset;
      if (!user) {
        const { data, error } = await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: { login_id: loginId },
        });
        if (error) throw error;
        user = data.user;
        fresh = true;
        console.log(`✔ ${loginId} 생성`);
      } else if (reset) {
        const { error } = await admin.auth.admin.updateUserById(user.id, { password });
        if (error) throw error;
        console.log(`✔ ${loginId} 비밀번호 재설정`);
      } else {
        console.log(`· ${loginId} 이미 있음 (비밀번호 유지)`);
      }
      // angel: 새로 만들거나 재설정했으면 변경 표시를 켠다. 그 밖에는 있는 줄을 그대로 두고, 줄이 없을 때만 켠 채로 넣는다
      const { error: upErr } = await admin
        .from("admins")
        .upsert(
          {
            user_id: user.id,
            login_id: loginId,
            display_name: loginId,
            ...(kind.mustChange ? { must_change_password: true } : {}),
          },
          { onConflict: "user_id", ignoreDuplicates: kind.mustChange && !fresh },
        );
      if (upErr) throw upErr;
    }
  }
  if (!any) console.error("ADMIN1_PASSWORD 같은 비밀번호 환경변수가 하나도 없습니다.");
  console.log("완료. 이제 /admin/login 에서 아이디+비밀번호로 로그인할 수 있습니다.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
