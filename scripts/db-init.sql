-- 테스트 전용 DB. 개발 DB(ourkit)와 분리해서 테스트가 개발 데이터를 지우지 않게 합니다.
CREATE DATABASE ourkit_test OWNER ourkit;
-- Playwright e2e 전용 DB (이미 만든 볼륨이면 e2e 서버 스크립트가 없을 때 만듭니다)
CREATE DATABASE ourkit_e2e OWNER ourkit;
