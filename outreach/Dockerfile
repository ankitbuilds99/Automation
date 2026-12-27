FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && mkdir -p /data && chown node:node /data
COPY outreach ./outreach
USER node
ENV NEYVRO_DB=/data/outreach.sqlite NEYVRO_HOST=0.0.0.0
EXPOSE 8790
CMD ["node","outreach/server.mjs"]
