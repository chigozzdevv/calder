FROM node:25.6.1-slim
WORKDIR /app
RUN npm install -g pnpm@12.3.4
COPY . .
RUN pnpm install --frozen-lockfile \
  && pnpm --filter @calder/sdk build \
  && pnpm --filter @calder/client build
ENV NODE_ENV=production
WORKDIR /app/client
EXPOSE 3000
CMD ["node_modules/.bin/next", "start", "--hostname", "0.0.0.0", "--port", "3000"]
