import { afterAll, beforeEach } from "vitest";
import { closeTestDb, resetDb } from "./helpers";

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await closeTestDb();
});
