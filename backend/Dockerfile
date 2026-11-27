FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate && npm run build

FROM postgres:15-bookworm
COPY --from=build /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY --from=build /app /app
COPY demo-start.sh /usr/local/bin/demo-start
RUN chmod +x /usr/local/bin/demo-start && install -d -o postgres -g postgres /tmp/lab-db /tmp/lab-socket
USER postgres
ENV NODE_ENV=production
EXPOSE 10000
ENTRYPOINT ["/bin/sh","/usr/local/bin/demo-start"]
