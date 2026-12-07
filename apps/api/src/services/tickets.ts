import { and, eq, gt, lt } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { tickets } from "../db/schema";
import { hashToken, randomToken } from "../lib/tokens";

export type TicketPurpose = (typeof tickets.$inferSelect)["purpose"];

/**
 * 1회용 표를 냅니다. 원문은 돌려주기만 하고 해시만 저장합니다.
 * 만료된 표는 이때 함께 치웁니다(따로 예약 작업을 두지 않음).
 */
export async function issueTicket(
  db: DbOrTx,
  input: {
    purpose: TicketPurpose;
    appId: string | null;
    payload: Record<string, unknown>;
    now: Date;
    ttlMs: number;
  },
): Promise<{ ticket: string; expiresAt: Date }> {
  await db.delete(tickets).where(lt(tickets.expiresAt, input.now));
  const ticket = randomToken();
  const expiresAt = new Date(input.now.getTime() + input.ttlMs);
  await db.insert(tickets).values({
    id: hashToken(ticket),
    purpose: input.purpose,
    appId: input.appId,
    payload: input.payload,
    expiresAt,
  });
  return { ticket, expiresAt };
}

/** 표를 씁니다. 지우면서 읽으므로 동시에 두 번 내도 한 번만 성공합니다. 없거나 만료·용도가 다르면 null. */
export async function consumeTicket(
  db: DbOrTx,
  purpose: TicketPurpose,
  ticket: string,
  now: Date,
): Promise<{ appId: string | null; payload: Record<string, unknown> } | null> {
  if (!ticket || ticket.length > 64) return null;
  const [row] = await db
    .delete(tickets)
    .where(
      and(
        eq(tickets.id, hashToken(ticket)),
        eq(tickets.purpose, purpose),
        gt(tickets.expiresAt, now),
      ),
    )
    .returning({ appId: tickets.appId, payload: tickets.payload });
  return row ?? null;
}
