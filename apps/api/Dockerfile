# Ourkit API. 빌드 컨텍스트는 저장소 루트입니다: docker build -f apps/api/Dockerfile .
FROM node:22-slim
ENV NODE_ENV=production PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=1
RUN corepack enable
WORKDIR /repo
COPY . .
# TS 소스를 tsx 로 바로 실행하므로 api 와 그 워크스페이스 의존성만 설치합니다.
RUN pnpm install --frozen-lockfile --prod=false --filter "@ourkit/api..."
WORKDIR /repo/apps/api
EXPOSE 8787
CMD ["pnpm", "start"]
