/** 테스트 전용 DB. docker-compose 가 처음 뜰 때 scripts/db-init.sql 로 만들어 둡니다. */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://ourkit:ourkit@localhost:54329/ourkit_test";
