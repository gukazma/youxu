# 放在发布包里用，发布包里只有打包好的 server/ 和 dist/，没有源码和 node_modules。
ARG BASE=node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
FROM ${BASE}
ARG APK_MIRROR=https://mirrors.aliyun.com/alpine
# git 用来检查登记的仓库还在不在。软件包有签名，用国内镜像站只是为了快
RUN sed -Ei "s#^https?://[^/]+(/alpine)?#${APK_MIRROR}#" /etc/apk/repositories && apk add --no-cache git openssh-client-default
WORKDIR /app
ENV NODE_ENV=production PM_DATA_DIR=/data PM_HOST=0.0.0.0 PM_PORT=8600 TZ=Asia/Shanghai HOME=/tmp
COPY server ./server
COPY dist ./dist
COPY VERSION ./
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8600
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD node -e "fetch('http://127.0.0.1:8600/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "--max-old-space-size=384", "server/index.mjs"]
