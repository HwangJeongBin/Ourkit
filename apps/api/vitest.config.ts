import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // 모든 테스트 파일이 같은 테스트 DB 를 쓰므로 파일 단위 병렬 실행을 끕니다.
    fileParallelism: false,
    globalSetup: ["./test/global-setup.ts"],
    setupFiles: ["./test/setup.ts"],
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    testTimeout: 20000,
  },
});
