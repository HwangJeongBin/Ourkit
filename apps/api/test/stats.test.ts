import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { events } from "../src/db/schema";
import { STATS_KINDS, type Section, formatSections, readStats } from "../src/services/stats";
import { addMember, newApp, newSpace } from "./app-helpers";
import { createTestApp, db, login } from "./helpers";

/**
 * 운영자 명령 stats(2-4, 설계 docs/usage-logging-design.md 4장): 테스트 DB 로 표마다 값을 확인하고 찍어 봅니다.
 * 시각은 모두 고정한 base 기준으로 직접 넣습니다(서버·DB 시계와 무관하게).
 */
const base = new Date("2026-11-20T00:00:00Z");
const day = 86_400_000;
const at = (d: number) => new Date(base.getTime() + d * day);
const range = { now: at(10), days: 30 };

type Ev = { name: string; props: Record<string, unknown>; template?: string; d?: number };
async function put(userId: string | null, visitId: string, list: Ev[]) {
  await db.insert(events).values(
    list.map((e) => ({
      at: at(e.d ?? 0.5),
      name: e.name,
      props: e.props,
      userId,
      visitId,
      platform: "web" as const,
      appVer: "test",
      template: e.template ?? null,
    })),
  );
}

const table = (sections: Section[], title: string) => {
  const s = sections.find((x) => x.title.startsWith(title));
  if (!s) throw new Error(`표 없음: ${title}`);
  return s.rows;
};

describe("사용 기록 보기(stats)", () => {
  it("처음 쓰는 흐름·AI로 만들기·오류·템플릿·화면·링크 표", async () => {
    const t = createTestApp();
    const minji = await login(t, "민지");
    const hani = await login(t, "하니");
    const solo = await login(t, "혼자"); // 가입만 하고 아무것도 안 함
    const space = await newSpace(t, minji);
    await addMember(t, minji, space, hani);
    const app = await newApp(t, minji, space, "qna");
    await db.execute(sql`
      INSERT INTO app_records (app_id, space_id, collection, author_user_id, data)
      VALUES (${app}, ${space}, 'answers', ${minji.userId}, '{}'::jsonb),
             (${app}, ${space}, 'answers', ${hani.userId}, '{}'::jsonb)`);
    // 시각을 base 로 맞춤
    await db.execute(sql`UPDATE users SET created_at = ${base.toISOString()}::timestamptz`);
    await db.execute(
      sql`UPDATE spaces SET created_at = ${base.toISOString()}::timestamptz WHERE name <> '우리 둘'`,
    );
    await db.execute(
      sql`UPDATE spaces SET created_at = ${at(0.1).toISOString()}::timestamptz WHERE name = '우리 둘'`,
    );
    // 2026-12-13 전 가입자처럼 가입과 같은 시각에 생긴 '내 공간'은 세지 않음
    await db.execute(sql`
      WITH p AS (
        INSERT INTO spaces (name, owner_id, created_at)
        VALUES ('내 공간', ${solo.userId}, ${base.toISOString()}::timestamptz) RETURNING id)
      INSERT INTO space_members (space_id, user_id, role, joined_at)
      SELECT id, ${solo.userId}, 'owner', ${base.toISOString()}::timestamptz FROM p`);
    await db.execute(sql`UPDATE apps SET created_at = ${at(0.2).toISOString()}::timestamptz`);

    await put(minji.userId, "visit_minji1", [
      { name: "screen_view", props: { screen: "home" } },
      { name: "screen_view", props: { screen: "templates", from: "space" } },
      { name: "screen_leave", props: { screen: "templates", ms: 4000, how: "nav" } },
      { name: "tpl_list_view", props: { category: "couple" } },
      { name: "tpl_open", props: {}, template: "couple-questions" },
      { name: "make_step", props: { step: 1 } },
      { name: "make_step", props: { step: 2 } },
      { name: "make_step", props: { step: 3 } },
      { name: "make_check", props: { result: "error", issues: ["not_html", "too_big"] } },
      {
        name: "make_exit",
        props: {
          last_step: 3,
          last_issues: ["not_html"],
          last_error_sig: "x is not defined",
          ms: 60000,
          had_code: true,
        },
      },
      { name: "make_exit_reason", props: { reason: "error_stuck" }, d: 2 },
      { name: "error_report_ask", props: { action: "shown" } },
      { name: "error_report_ask", props: { action: "send" } },
      { name: "error_report", props: { where: "repeat", ok: true } },
      { name: "app_open", props: { engine: "qna", via: "space", load_ms: 300 }, template: "user" },
      { name: "app_open", props: { engine: "html", via: "push", load_ms: 900 }, template: "user" },
      {
        name: "app_run_error",
        props: { kind: "error", sig: "x is not defined" },
        template: "user",
      },
      {
        name: "sdk_fail",
        props: { method: "collection.add", code: "forbidden" },
        template: "user",
      },
      { name: "api_fail", props: { route: "/apps/:id", status: 0, network: true } },
      { name: "push_prompt", props: { action: "on" } },
      { name: "push_open", props: { kind: "added" }, d: 3 },
    ]);
    await put(hani.userId, "visit_hani01", [
      { name: "make_step", props: { step: 1 } },
      { name: "make_upload", props: { ok: true, rounds: 2, total_ms: 120000 } },
      { name: "screen_leave", props: { screen: "home", ms: 2000, how: "close" } },
    ]);
    // 로그인하지 않은 링크 참여자 둘(한 명만 참여·가입하러 감)
    await put(null, "visit_guest1", [
      { name: "link_open", props: { nickname_mode: "optional" }, template: "couple-questions" },
      { name: "link_join", props: { nickname_mode: "optional" }, template: "couple-questions" },
      { name: "link_signup_click", props: {}, template: "couple-questions" },
    ]);
    await put(null, "visit_guest2", [
      { name: "link_open", props: { nickname_mode: "optional" }, template: "couple-questions" },
    ]);
    // 기간 밖(40일 전) 기록은 세지 않음
    await put(solo.userId, "visit_old001", [{ name: "make_step", props: { step: 1 }, d: -40 }]);

    const out: Record<string, Section[]> = {};
    for (const k of STATS_KINDS) out[k] = await readStats(db, k, range);

    // 처음 쓰는 흐름: 3명 가입, 새 공간은 민지·하니, 초대는 민지, 다른 사람이 있는 공간 2명, 앱 1, 기록 2, 다시 옴 1(민지 2·3일째)
    expect(
      Object.fromEntries(table(out.funnel ?? [], "처음 쓰는 흐름").map((r) => [r.단계, r.사람])),
    ).toEqual({
      가입: 3,
      "공간을 만들거나 들어감": 2,
      "초대 링크 만듦": 1,
      "공간에 다른 사람이 있음": 2,
      "앱을 만듦": 1,
      "기록을 남김": 2,
      "다음 날~7일 안에 다시 옴": 1,
    });

    const make = out.make ?? [];
    expect(table(make, "단계별 사람 수")).toEqual([
      { 단계: 1, 사람: 2 },
      { 단계: 2, 사람: 1 },
      { 단계: 3, 사람: 1 },
    ]);
    expect(table(make, "올리기")).toEqual([
      { 결과: "성공", 번: 1, 평균_고친_횟수: 2, 평균_초: 120 },
    ]);
    expect(table(make, "올리지 않고 나감")).toEqual([
      { 나간_단계: 3, 번: 1, 코드_있었음: 1, 평균_초: 60 },
    ]);
    expect(table(make, "나갈 때 걸려 있던")).toEqual([{ 검사_항목: "not_html", 번: 1 }]);
    expect(
      table(make, "검사에 걸린")
        .map((r) => r.검사_항목)
        .sort(),
    ).toEqual(["not_html", "too_big"]);
    expect(table(make, '"어디서')).toEqual([{ 이유: "error_stuck", 번: 1 }]);
    expect(table(make, "Ourkit에 오류 알리기")).toEqual([
      { 어디서: "repeat", 성공: "true", 번: 1, 사람: 1 },
    ]);
    expect(
      table(make, '"코드를 보내')
        .map((r) => r.고른_것)
        .sort(),
    ).toEqual(["send", "shown"]);

    const errs = out.errors ?? [];
    expect(table(errs, "앱 실행 오류")).toEqual([
      { 종류: "error", 오류: "x is not defined", 템플릿: "user", 번: 1, 사람: 1 },
    ]);
    expect(table(errs, "연결 다리")[0]).toMatchObject({
      함수: "collection.add",
      코드: "forbidden",
    });
    expect(table(errs, "API 실패")[0]).toMatchObject({ 경로: "/apps/:id", 연결: "연결 실패" });

    const tpl = out.templates ?? [];
    expect(table(tpl, "템플릿 목록")).toEqual([{ 공간_종류: "couple", 본_번: 1, 사람: 1 }]);
    const byTpl = Object.fromEntries(table(tpl, "템플릿별").map((r) => [r.템플릿, r]));
    expect(byTpl.user).toMatchObject({ 만든_앱: 1, 두명_이상_기록: 1, 앱_연_번: 2 });
    expect(byTpl["couple-questions"]).toMatchObject({ 연_사람: 1, 만든_앱: 0 });
    expect(table(tpl, "앱 여는 시간").length).toBe(2);

    const scr = out.screens ?? [];
    const home = table(scr, "화면별").find((r) => r.화면 === "home");
    expect(home).toMatchObject({ 본_번: 1, 여기서_앱_닫음: 1 });
    expect(table(scr, "많이 다니는 길")).toEqual([{ 어디서: "space", 어디로: "templates", 번: 1 }]);

    const lk = out.links ?? [];
    expect(table(lk, "링크로 온 사람")).toEqual([
      { 템플릿: "couple-questions", 연_사람: 2, 참여: 1, 나도_만들기: 1 },
    ]);
    expect(table(lk, "알림 받기")).toEqual([{ 선택: "on", 번: 1, 사람: 1 }]);
    expect(table(lk, "알림을 눌러")).toEqual([{ 알림_종류: "added", 눌러_들어옴: 1, 사람: 1 }]);

    // 명령 창에 찍히는 모양(사람이 눈으로 확인)
    for (const k of STATS_KINDS) console.log(`\n=== ${k} ===\n${formatSections(out[k] ?? [])}`);
  });

  it("기록이 없으면 '(아직 없음)'으로 찍음", async () => {
    const text = formatSections(await readStats(db, "errors", range));
    expect(text).toContain("■ 앱 실행 오류");
    expect(text).toContain("(아직 없음)");
  });
});
