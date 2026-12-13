import { DELETED_RETENTION_DAYS } from "@ourkit/schema";
import { eq, inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { appKv, appRecords, apps, sessions, spaces } from "../src/db/schema";
import { purgeDeleted } from "../src/services/purge";
import { addMember, newApp, newSpace } from "./app-helpers";
import { call, createTestApp, db, login } from "./helpers";

/**
 * 지운 공간·앱·기록을 보관 기간(DELETED_RETENTION_DAYS)이 지나면 DB 에서 완전히 지움(4-6).
 * 아직 쓰는 것과 기간이 덜 지난 것은 남기고, 공간·앱을 지우면 그 안의 것도 함께(FK cascade) 사라져야 함.
 */
const DAY = 24 * 60 * 60 * 1000;
const col = (appId: string) => `/v1/apps/${appId}/data/collections/answers`;

async function addAnswer(
  t: ReturnType<typeof createTestApp>,
  who: Awaited<ReturnType<typeof login>>,
  appId: string,
) {
  const r = await call(t, who, "POST", col(appId), { questionId: "q1", text: "답" });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}

describe("지운 데이터 완전히 지우기", () => {
  it("기간이 지난 기록·앱·공간만 지우고, 그 안의 것도 함께 지움", async () => {
    const t = createTestApp();
    const owner = await login(t, "정리 주인");
    const friend = await login(t, "정리 친구");
    const spaceId = await newSpace(t, owner);
    await addMember(t, owner, spaceId, friend);

    // 남을 앱: 살아 있는 기록 하나, 오래전에 지운 기록 하나, 최근에 지운 기록 하나
    const liveApp = await newApp(t, owner, spaceId);
    const keep = await addAnswer(t, owner, liveApp);
    const oldRec = await addAnswer(t, owner, liveApp);
    const newRec = await addAnswer(t, owner, liveApp);
    expect((await call(t, owner, "DELETE", `${col(liveApp)}/${oldRec}`)).status).toBe(200);
    expect((await call(t, owner, "DELETE", `${col(liveApp)}/${newRec}`)).status).toBe(200);

    // 오래전에 지운 앱(기록·kv 포함), 최근에 지운 앱
    const oldApp = await newApp(t, owner, spaceId);
    const oldAppRec = await addAnswer(t, owner, oldApp);
    expect(
      (await call(t, owner, "PUT", `/v1/apps/${oldApp}/data/kv/me/memo`, { value: "x" })).status,
    ).toBe(200);
    const recentApp = await newApp(t, owner, spaceId);
    expect((await call(t, owner, "DELETE", `/v1/apps/${oldApp}`)).status).toBe(200);
    expect((await call(t, owner, "DELETE", `/v1/apps/${recentApp}`)).status).toBe(200);

    // 혼자 쓰다 나가 지워진 공간(앱·기록 포함)
    const soloSpace = await newSpace(t, friend, "혼자");
    const soloApp = await newApp(t, friend, soloSpace);
    const soloRec = await addAnswer(t, friend, soloApp);
    expect((await call(t, friend, "POST", `/v1/spaces/${soloSpace}/leave`, {})).status).toBe(200);

    const now = new Date();
    const old = new Date(now.getTime() - (DELETED_RETENTION_DAYS + 1) * DAY);
    const recent = new Date(now.getTime() - (DELETED_RETENTION_DAYS - 1) * DAY);
    await db.update(appRecords).set({ deletedAt: old }).where(eq(appRecords.id, oldRec));
    await db.update(appRecords).set({ deletedAt: recent }).where(eq(appRecords.id, newRec));
    await db.update(apps).set({ deletedAt: old }).where(eq(apps.id, oldApp));
    await db.update(apps).set({ deletedAt: recent }).where(eq(apps.id, recentApp));
    await db.update(spaces).set({ deletedAt: old }).where(eq(spaces.id, soloSpace));

    await purgeDeleted(db, now);

    const recIds = (
      await db
        .select({ id: appRecords.id })
        .from(appRecords)
        .where(inArray(appRecords.id, [keep, oldRec, newRec, oldAppRec, soloRec]))
    ).map((r) => r.id);
    expect(recIds.sort()).toEqual([keep, newRec].sort());

    const appIds = (
      await db
        .select({ id: apps.id })
        .from(apps)
        .where(inArray(apps.id, [liveApp, oldApp, recentApp, soloApp]))
    ).map((r) => r.id);
    expect(appIds.sort()).toEqual([liveApp, recentApp].sort());

    const spaceIds = (
      await db
        .select({ id: spaces.id })
        .from(spaces)
        .where(inArray(spaces.id, [spaceId, soloSpace]))
    ).map((r) => r.id);
    expect(spaceIds).toEqual([spaceId]);

    expect(await db.select().from(appKv).where(eq(appKv.appId, oldApp))).toHaveLength(0);

    // 만료된 세션은 지우고, 쓰는 세션(이 테스트의 로그인)은 남김
    const [expired] = await db
      .insert(sessions)
      .values({
        id: `purge-expired-${crypto.randomUUID()}`,
        userId: owner.userId,
        client: "web",
        expiresAt: new Date(now.getTime() - DAY),
      })
      .returning({ id: sessions.id });
    await purgeDeleted(db, now);
    expect(
      await db
        .select()
        .from(sessions)
        .where(eq(sessions.id, expired?.id ?? "")),
    ).toHaveLength(0);

    // 남은 앱은 그대로 씀(로그인도 그대로)
    const list = await call(t, owner, "GET", col(liveApp));
    expect(list.body.records.map((r: { id: string }) => r.id)).toEqual([keep]);
  });
});
