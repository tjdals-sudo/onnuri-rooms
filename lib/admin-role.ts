/** 직원 아이디 형식: admin1~99(장소 예약), angel1~99(엔젤트리 전용) */
export const LOGIN_ID = /^(admin|angel)[1-9][0-9]?$/;

/** 엔젤트리만 쓰는 계정인지 (화면 메뉴·이동용. 실제 권한은 DB RLS 가 막는다) */
export const isAngelOnly = (loginId: string | null | undefined) => Boolean(loginId?.startsWith("angel"));

/** 엔젤트리 전용 계정이 열 수 있는 /admin 주소 */
export const angelAllowedPath = (path: string) =>
  /^\/admin\/(angel|account|login)(\/|$)/.test(path);
