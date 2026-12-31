FROM node:22-alpine

WORKDIR /app
COPY package.json index.mjs ws.mjs ./

RUN mkdir -p /data/snapshots && chown -R node:node /app /data
USER node

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV DATA_DIR=/data

EXPOSE 3000
CMD ["node", "index.mjs"]
