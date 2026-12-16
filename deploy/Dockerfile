# 빌드는 GitHub Actions에서 한다. 서버에서는 이미지를 받아 실행만 한다.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
# better-sqlite3·argon2는 패키지 안의 미리 빌드된 파일을 쓰므로 설치 스크립트(컴파일)가 필요 없다
RUN npm ci --ignore-scripts
COPY server server
COPY web web
RUN npm run build && npm prune --omit=dev && mkdir -p server/node_modules

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=3080 \
    DATA_DIR=/data \
    BACKUP_DIR=/backups \
    WEB_DIR=/app/web/dist \
    TZ=Asia/Seoul
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/server/package.json server/
COPY --from=build /app/server/node_modules server/node_modules
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/web/dist web/dist
# node 사용자 = UID 1000
USER node
EXPOSE 3080
CMD ["node", "server/dist/main.js"]
