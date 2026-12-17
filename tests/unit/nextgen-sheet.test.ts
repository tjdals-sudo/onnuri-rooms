import { describe, expect, it } from "vitest";
import { matchRooms, parseCsv, parseNextgenTab, tabYear } from "@/lib/nextgen-sheet";

const CSV = `2026 차세대 일요주일 장소예약 11-12월,,,,,,
11-12월,"꿈아이홀
14:00~17:00","누리홀
14:00~17:00","믿음홀 
14:00~17:00","401~402호
14:00-16:30","오병이어#1-2
14:00-17:00","사랑홀
※ 사용시간 아래 표기",비고
11/1,유치부,와이미션,,유년부,큐티스쿨,,
,수용인원: 100,,,,,,
12/13,유년부,유아부,유치부,14:30-16:30,부부학교,소년부,메모
12/20,,,,"초등부 15:00~16:00",,유아부 13:00-14:00,`;

describe("차세대 시트 읽기", () => {
  it("따옴표 안의 줄바꿈을 한 칸으로 읽는다", () => {
    const rows = parseCsv(CSV);
    expect(rows[1][1]).toBe("꿈아이홀\n14:00~17:00");
    expect(rows[1]).toHaveLength(8);
    expect(tabYear(rows)).toBe("2026");
    expect(tabYear([["", ""]])).toBeUndefined();
  });

  it("날짜·장소·시간·팀을 뽑고, 시간만 적힌 칸은 건너뛰며 알린다", () => {
    const { entries, warnings } = parseNextgenTab(parseCsv(CSV), "2026");
    expect(entries).toContainEqual({ dateKey: "2026-11-01", roomLabel: "꿈아이홀", start: "14:00", end: "17:00", team: "유치부" });
    expect(entries).toContainEqual({ dateKey: "2026-11-01", roomLabel: "401~402호", start: "14:00", end: "16:30", team: "유년부" });
    expect(entries).toContainEqual({ dateKey: "2026-12-20", roomLabel: "401~402호", start: "15:00", end: "16:00", team: "초등부" });
    expect(entries.filter((e) => e.dateKey === "2026-12-13")).toHaveLength(4); // 시간만 있는 칸·비고 제외
    // 제목에 시간이 없는 열은 칸에 적힌 시간을 쓴다
    expect(entries).toContainEqual({ dateKey: "2026-12-20", roomLabel: "사랑홀", start: "13:00", end: "14:00", team: "유아부" });
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain("2026-12-13 401~402호");
    expect(warnings[1]).toContain("2026-12-13 사랑홀: '소년부'에 시간이 없어");
  });

  it("열 제목을 장소에 맞춘다", () => {
    const rooms = ["꿈아이홀", "401·402호", "오병이어1(왼쪽)", "오병이어2(오른쪽)", "식당"].map((name) => ({ name }));
    expect(matchRooms("401~402호", rooms).map((r) => r.name)).toEqual(["401·402호"]);
    expect(matchRooms("오병이어#1-2", rooms).map((r) => r.name)).toEqual(["오병이어1(왼쪽)", "오병이어2(오른쪽)"]);
    expect(matchRooms("체육관", rooms)).toEqual([]);
  });
});
