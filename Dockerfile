FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY index.html tsconfig.json vite.config.mjs ./
COPY src ./src
COPY fixtures ./fixtures
COPY mock ./mock
RUN npm run build:demo

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
COPY --from=build /app/dist-demo ./dist-demo
COPY mock ./mock
COPY fixtures ./fixtures
COPY demo/server.mjs ./demo/server.mjs
USER node
EXPOSE 8080
CMD ["node", "demo/server.mjs"]
