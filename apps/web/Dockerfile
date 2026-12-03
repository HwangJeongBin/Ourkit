# Ourkit 웹(SPA + OG 서버). 빌드 컨텍스트는 저장소 루트입니다:
#   docker build -f apps/web/Dockerfile --build-arg VITE_API_ORIGIN=https://api.<도메인> .
FROM node:22-slim
ARG VITE_API_ORIGIN
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=1
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile --filter "@ourkit/web..."
# VITE_API_ORIGIN 은 빌드할 때 번들에 들어갑니다. 개발용 로그인(VITE_DEV_LOGIN)은 넣지 않습니다.
RUN test -n "$VITE_API_ORIGIN" && VITE_API_ORIGIN=$VITE_API_ORIGIN pnpm --filter @ourkit/web build
ENV NODE_ENV=production PORT=8080 DIST_DIR=/repo/apps/web/dist
WORKDIR /repo/apps/web
EXPOSE 8080
CMD ["pnpm", "start"]
