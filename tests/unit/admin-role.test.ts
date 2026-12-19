import { describe, expect, it } from "vitest";
import { LOGIN_ID, angelAllowedPath, isAngelOnly } from "@/lib/admin-role";

describe("admin-role", () => {
  it("아이디 형식", () => {
    for (const ok of ["admin1", "admin99", "angel1", "angel42"]) expect(LOGIN_ID.test(ok)).toBe(true);
    for (const bad of ["admin0", "angel100", "angel", "Angel1x", "xangel1", "user1"]) expect(LOGIN_ID.test(bad)).toBe(false);
  });
  it("엔젤트리 전용 계정", () => {
    expect(isAngelOnly("angel1")).toBe(true);
    expect(isAngelOnly("admin1")).toBe(false);
    expect(isAngelOnly(undefined)).toBe(false);
    expect(isAngelOnly(null)).toBe(false);
  });
  it("엔젤트리 전용 계정이 열 수 있는 주소", () => {
    for (const ok of ["/admin/angel", "/admin/angel/x", "/admin/account", "/admin/login"]) expect(angelAllowedPath(ok)).toBe(true);
    for (const bad of ["/admin", "/admin/rooms", "/admin/history", "/admin/angelx", "/admin/accounts"]) expect(angelAllowedPath(bad)).toBe(false);
  });
});
