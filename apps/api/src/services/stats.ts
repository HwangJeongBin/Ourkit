import { type SQL, sql } from "drizzle-orm";
import type { DbOrTx } from "../db/client";

/**
 * 사용 기록 보기(설계 docs/usage-logging-design.md 4장, 2-4). 운영자 명령 `stats` 가 표로 찍습니다.
 * - DB 에 이미 시각이 남는 일(가입·공간·초대·앱·기록)은 그 표를 읽고, 화면에서만 아는 일은 events 를 읽습니다.
 * - 사람 수는 로그인했으면 user_id, 아니면 visit_id(화면을 연 한 번)로 셉니다.
 * - 기간은 지금부터 days 일 전까지(기본 30일, 기록 보관이 90일이라 그 이상은 의미 없음).
 */

export const STATS_KINDS = ["funnel", "make", "errors", "templates", "screens", "links"] as const;
export type StatsKind = (typeof STATS_KINDS)[number];

export type Row = Record<string, string | number | null>;
export interface Section {
  title: string;
  rows: Row[];
}

export interface StatsRange {
  now: Date;
  days: number;
}

/** 순위 표 길이 */
const TOP = 15;

const who = sql.raw("coalesce(user_id::text, visit_id)");

async function rows(db: DbOrTx, q: SQL): Promise<Row[]> {
  const out = (await db.execute(q)) as unknown as Record<string, unknown>[];
  // count 는 bigint 라 글자로 옵니다. 숫자로 보이게 바꿉니다.
  return out.map((r) =>
    Object.fromEntries(
      Object.entries(r).map(([k, v]) => [
        k,
        v === null || typeof v === "number"
          ? v
          : typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v)
            ? Number(v)
            : String(v),
      ]),
    ),
  );
}

/** 날짜를 그대로 넘기면 드라이버가 받지 않아(fetch_types 끔) 시각 글자로 넘깁니다 */
const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

function since(r: StatsRange): SQL {
  return ts(new Date(r.now.getTime() - r.days * 86_400_000));
}

/** 가입 → 공간 → 초대 → 둘 이상 → 첫 앱 → 첫 기록 → 7일 안에 다시 옴 (그 기간에 가입한 사람 기준) */
async function funnel(db: DbOrTx, r: StatsRange): Promise<Section[]> {
  const from = since(r);
  const [c] = await rows(
    db,
    sql`
    with u as (select id, created_at from users where created_at >= ${from} and created_at < ${ts(r.now)})
    select
      (select count(*) from u) as signup,
      (select count(*) from u where exists (
        select 1 from space_members m where m.user_id = u.id and not exists (
          -- 2026-12-13 전 가입자는 가입과 같은 시각에 '내 공간'이 생겼으므로 그것만 뺍니다.
          select 1 from spaces p where p.id = m.space_id and p.owner_id = u.id
            and p.created_at = u.created_at))) as space,
      (select count(*) from u where exists (
        select 1 from space_invites i where i.created_by = u.id)) as invite,
      (select count(*) from u where exists (
        select 1 from space_members m join space_members o
          on o.space_id = m.space_id and o.user_id <> m.user_id
        where m.user_id = u.id)) as together,
      (select count(*) from u where exists (
        select 1 from apps a where a.creator_id = u.id)) as first_app,
      (select count(*) from u where exists (
        select 1 from app_records x where x.author_user_id = u.id)) as first_record,
      (select count(*) from u where exists (
        select 1 from events e where e.user_id = u.id
          and e.at >= u.created_at + interval '1 day'
          and e.at < u.created_at + interval '8 days')) as returned_7d
  `,
  );
  const labels: [string, string][] = [
    ["signup", "가입"],
    ["space", "공간을 만들거나 들어감"],
    ["invite", "초대 링크 만듦"],
    ["together", "공간에 다른 사람이 있음"],
    ["first_app", "앱을 만듦"],
    ["first_record", "기록을 남김"],
    ["returned_7d", "다음 날~7일 안에 다시 옴"],
  ];
  const total = Number(c?.signup ?? 0);
  return [
    {
      title: `처음 쓰는 흐름 (최근 ${r.days}일 가입자, 다시 옴은 기록을 켠 사람만)`,
      rows: labels.map(([k, label]) => {
        const n = Number(c?.[k] ?? 0);
        return { 단계: label, 사람: n, 비율: total ? `${Math.round((n / total) * 100)}%` : "-" };
      }),
    },
  ];
}

/** 'AI로 만들기': 단계별 사람 수, 올림, 나간 곳과 그때 보던 것, 이유 */
async function make(db: DbOrTx, r: StatsRange): Promise<Section[]> {
  const from = since(r);
  const inRange = sql`at >= ${from} and at < ${ts(r.now)}`;
  const steps = await rows(
    db,
    sql`select props->>'step' as 단계, count(distinct ${who}) as 사람
        from events where name = 'make_step' and ${inRange}
        group by 1 order by 1`,
  );
  const uploads = await rows(
    db,
    sql`select case when (props->>'ok')::boolean then '성공' else coalesce(props->>'code', '실패') end as 결과,
          count(*) as 번, round(avg((props->>'rounds')::numeric), 1) as 평균_고친_횟수,
          round(avg((props->>'total_ms')::numeric) / 1000) as 평균_초
        from events where name = 'make_upload' and ${inRange}
        group by 1 order by 2 desc`,
  );
  const exits = await rows(
    db,
    sql`select props->>'last_step' as 나간_단계,
          count(*) as 번,
          sum(case when (props->>'had_code')::boolean then 1 else 0 end) as 코드_있었음,
          round(avg((props->>'ms')::numeric) / 1000) as 평균_초
        from events where name = 'make_exit' and ${inRange}
        group by 1 order by 1`,
  );
  const exitIssues = await rows(
    db,
    sql`select i as 검사_항목, count(*) as 번
        from events, jsonb_array_elements_text(props->'last_issues') as i
        where name = 'make_exit' and ${inRange}
        group by 1 order by 2 desc limit ${TOP}`,
  );
  const exitErrors = await rows(
    db,
    sql`select props->>'last_error_sig' as 오류, count(*) as 번
        from events where name = 'make_exit' and props ? 'last_error_sig' and ${inRange}
        group by 1 order by 2 desc limit ${TOP}`,
  );
  const checks = await rows(
    db,
    sql`select i as 검사_항목, count(*) as 번, count(distinct ${who}) as 사람
        from events, jsonb_array_elements_text(props->'issues') as i
        where name = 'make_check' and ${inRange}
        group by 1 order by 2 desc limit ${TOP}`,
  );
  const reasons = await rows(
    db,
    sql`select props->>'reason' as 이유, count(*) as 번
        from events where name = 'make_exit_reason' and ${inRange}
        group by 1 order by 2 desc`,
  );
  const reports = await rows(
    db,
    sql`select props->>'where' as 어디서, props->>'ok' as 성공, count(*) as 번,
          count(distinct ${who}) as 사람
        from events where name = 'error_report' and ${inRange}
        group by 1, 2 order by 3 desc`,
  );
  const reportAsks = await rows(
    db,
    sql`select props->>'action' as 고른_것, count(*) as 번
        from events where name = 'error_report_ask' and ${inRange}
        group by 1 order by 2 desc`,
  );
  return [
    {
      title: "단계별 사람 수 (1 시작 → 2 설명 복사 → 3 AI를 열거나 코드를 넣음 → 4 검사 통과)",
      rows: steps,
    },
    { title: "올리기", rows: uploads },
    { title: "올리지 않고 나감: 단계", rows: exits },
    { title: "나갈 때 걸려 있던 검사 항목", rows: exitIssues },
    { title: "나갈 때 보던 미리보기 오류", rows: exitErrors },
    { title: "검사에 걸린 항목(전체)", rows: checks },
    { title: '"어디서 막혔나요?" 답', rows: reasons },
    { title: "Ourkit에 오류 알리기 (어디서, 성공 여부)", rows: reports },
    { title: '"코드를 보내 주시면 저희가 볼게요" 물음', rows: reportAsks },
  ];
}

/** 실행 오류·미리보기 오류·연결 다리 실패·API 실패·화면 오류 순위 */
async function errorsOf(db: DbOrTx, r: StatsRange): Promise<Section[]> {
  const from = since(r);
  const inRange = sql`at >= ${from} and at < ${ts(r.now)}`;
  const run = await rows(
    db,
    sql`select props->>'kind' as 종류, props->>'sig' as 오류, coalesce(template, '-') as 템플릿,
          count(*) as 번, count(distinct ${who}) as 사람
        from events where name = 'app_run_error' and ${inRange}
        group by 1, 2, 3 order by 4 desc limit ${TOP}`,
  );
  const preview = await rows(
    db,
    sql`select props->>'kind' as 종류, props->>'sig' as 오류, count(*) as 번, count(distinct ${who}) as 사람
        from events where name = 'make_preview_error' and ${inRange}
        group by 1, 2 order by 3 desc limit ${TOP}`,
  );
  const sdk = await rows(
    db,
    sql`select props->>'method' as 함수, props->>'code' as 코드, coalesce(template, '-') as 템플릿,
          count(*) as 번, count(distinct ${who}) as 사람
        from events where name = 'sdk_fail' and ${inRange}
        group by 1, 2, 3 order by 4 desc limit ${TOP}`,
  );
  const api = await rows(
    db,
    sql`select props->>'route' as 경로, props->>'status' as 상태, coalesce(props->>'code', '-') as 코드,
          case when (props->>'network')::boolean then '연결 실패' else '' end as 연결,
          count(*) as 번, count(distinct ${who}) as 사람
        from events where name = 'api_fail' and ${inRange}
        group by 1, 2, 3, 4 order by 5 desc limit ${TOP}`,
  );
  const client = await rows(
    db,
    sql`select props->>'where' as 화면, props->>'kind' as 종류, coalesce(props->>'sig', '-') as 오류,
          count(*) as 번
        from events where name = 'client_error' and ${inRange}
        group by 1, 2, 3 order by 4 desc limit ${TOP}`,
  );
  return [
    { title: "앱 실행 오류 (템플릿 user = 직접 만든 앱)", rows: run },
    { title: "AI로 만들기 미리보기 오류", rows: preview },
    { title: "연결 다리(window.ourkit) 실패", rows: sdk },
    { title: "API 실패", rows: api },
    { title: "우리 화면 오류", rows: client },
  ];
}

/** 템플릿: 목록에서 보고 → 열고 → 만들고, 만든 앱을 실제로 쓰나(DB), 앱 여는 시간 */
async function templates(db: DbOrTx, r: StatsRange): Promise<Section[]> {
  const from = since(r);
  const inRange = sql`at >= ${from} and at < ${ts(r.now)}`;
  const lists = await rows(
    db,
    sql`select props->>'category' as 공간_종류, count(*) as 본_번, count(distinct ${who}) as 사람
        from events where name = 'tpl_list_view' and ${inRange}
        group by 1 order by 2 desc`,
  );
  const funnelRows = await rows(
    db,
    sql`
    with ev as (
      select template,
        count(distinct ${who}) filter (where name = 'tpl_open') as opened,
        count(*) filter (where name = 'tpl_create') as created_ev,
        count(*) filter (where name = 'app_open') as app_opens
      from events where template is not null and ${inRange}
      group by template
    ), made as (
      select coalesce(a.template_id, 'user') as template,
        count(*) as apps,
        count(*) filter (where (
          select count(distinct x.author_user_id) from app_records x
          where x.app_id = a.id and x.deleted_at is null) >= 2) as together
      from apps a where a.created_at >= ${from} and a.created_at < ${ts(r.now)} and a.deleted_at is null
      group by 1
    )
    select coalesce(ev.template, made.template) as 템플릿,
      coalesce(ev.opened, 0) as 연_사람,
      coalesce(made.apps, 0) as 만든_앱,
      coalesce(made.together, 0) as 두명_이상_기록,
      coalesce(ev.app_opens, 0) as 앱_연_번
    from ev full join made on made.template = ev.template
    order by 3 desc, 2 desc limit ${TOP * 2}
  `,
  );
  const opens = await rows(
    db,
    sql`select props->>'engine' as 엔진, props->>'via' as 들어온_곳, count(*) as 번,
          percentile_cont(0.5) within group (order by (props->>'load_ms')::numeric)::int as 중간_ms,
          percentile_cont(0.9) within group (order by (props->>'load_ms')::numeric)::int as 느린10_ms
        from events where name = 'app_open' and ${inRange}
        group by 1, 2 order by 3 desc`,
  );
  return [
    { title: "템플릿 목록을 본 곳", rows: lists },
    {
      title: "템플릿별: 연 사람 → 만든 앱 → 함께 씀(두 명 이상이 기록한 앱), 앱 연 번",
      rows: funnelRows,
    },
    { title: "앱 여는 시간(화면에 들어와 다 뜰 때까지)", rows: opens },
  ];
}

/** 화면: 어디로 이동하고 어디서 떠나나(머문 시간) */
async function screens(db: DbOrTx, r: StatsRange): Promise<Section[]> {
  const from = since(r);
  const inRange = sql`at >= ${from} and at < ${ts(r.now)}`;
  const views = await rows(
    db,
    sql`
    select v.screen as 화면, v.views as 본_번, v.people as 사람,
      coalesce(l.closed, 0) as 여기서_앱_닫음, coalesce(l.hidden, 0) as 여기서_숨김,
      l.median_s as 머문_중간_초
    from (
      select props->>'screen' as screen, count(*) as views, count(distinct ${who}) as people
      from events where name = 'screen_view' and ${inRange} group by 1
    ) v left join (
      select props->>'screen' as screen,
        count(*) filter (where props->>'how' = 'close') as closed,
        count(*) filter (where props->>'how' = 'hidden') as hidden,
        round((percentile_cont(0.5) within group (order by (props->>'ms')::numeric) / 1000)::numeric, 1) as median_s
      from events where name = 'screen_leave' and ${inRange} group by 1
    ) l on l.screen = v.screen
    order by 2 desc limit ${TOP * 2}
  `,
  );
  const moves = await rows(
    db,
    sql`select props->>'from' as 어디서, props->>'screen' as 어디로, count(*) as 번
        from events where name = 'screen_view' and props ? 'from' and ${inRange}
        group by 1, 2 order by 3 desc limit ${TOP}`,
  );
  return [
    { title: "화면별: 본 번·사람, 그 화면에서 떠난 번(앱 닫음·숨김), 머문 시간", rows: views },
    { title: "많이 다니는 길", rows: moves },
  ];
}

/** 링크 참여자(열기 → 참여 → 나도 만들기)와 알림(권한 선택, 눌러 들어옴) */
async function links(db: DbOrTx, r: StatsRange): Promise<Section[]> {
  const from = since(r);
  const inRange = sql`at >= ${from} and at < ${ts(r.now)}`;
  const link = await rows(
    db,
    sql`select coalesce(template, '-') as 템플릿,
          count(distinct ${who}) filter (where name = 'link_open') as 연_사람,
          count(distinct ${who}) filter (where name = 'link_join') as 참여,
          count(distinct ${who}) filter (where name = 'link_signup_click') as 나도_만들기
        from events where name in ('link_open', 'link_join', 'link_signup_click') and ${inRange}
        group by 1 order by 2 desc limit ${TOP}`,
  );
  const prompt = await rows(
    db,
    sql`select props->>'action' as 선택, count(*) as 번, count(distinct ${who}) as 사람
        from events where name = 'push_prompt' and ${inRange}
        group by 1 order by 2 desc`,
  );
  const opened = await rows(
    db,
    sql`select props->>'kind' as 알림_종류, count(*) as 눌러_들어옴, count(distinct ${who}) as 사람
        from events where name = 'push_open' and ${inRange}
        group by 1 order by 2 desc`,
  );
  return [
    { title: "링크로 온 사람: 열기 → 참여 → '나도 만들기' 누름", rows: link },
    { title: "알림 받기 물음에 고른 것", rows: prompt },
    { title: "알림을 눌러 들어옴", rows: opened },
  ];
}

const RUNNERS: Record<StatsKind, (db: DbOrTx, r: StatsRange) => Promise<Section[]>> = {
  funnel,
  make,
  errors: errorsOf,
  templates,
  screens,
  links,
};

export function readStats(db: DbOrTx, kind: StatsKind, range: StatsRange): Promise<Section[]> {
  return RUNNERS[kind](db, range);
}

/** 표를 글자로(명령 창에 찍기 좋게). 한글은 두 칸으로 셉니다. */
export function formatSections(sections: Section[]): string {
  const width = (s: string) => [...s].reduce((n, ch) => n + (/[ㄱ-힣]/.test(ch) ? 2 : 1), 0);
  const pad = (s: string, w: number) => s + " ".repeat(Math.max(0, w - width(s)));
  const out: string[] = [];
  for (const sec of sections) {
    out.push(`■ ${sec.title}`);
    if (sec.rows.length === 0) {
      out.push("  (아직 없음)", "");
      continue;
    }
    const cols = Object.keys(sec.rows[0] ?? {});
    const cell = (v: unknown) => (v === null || v === undefined ? "-" : String(v));
    const widths = cols.map((c) => Math.max(width(c), ...sec.rows.map((r) => width(cell(r[c])))));
    out.push(`  ${cols.map((c, i) => pad(c, widths[i] ?? 0)).join("  ")}`);
    out.push(`  ${widths.map((w) => "-".repeat(w)).join("  ")}`);
    for (const r of sec.rows) {
      out.push(`  ${cols.map((c, i) => pad(cell(r[c]), widths[i] ?? 0)).join("  ")}`);
    }
    out.push("");
  }
  return out.join("\n");
}
