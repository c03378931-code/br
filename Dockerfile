FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
COPY client/package.json ./client/package.json
COPY server/package.json ./server/package.json
RUN npm ci

COPY . .

# Generate the Prisma client for PostgreSQL (no production secrets are baked in).
ENV DATABASE_URL=postgresql://build:build@127.0.0.1:5432/backerbridge
RUN npm run db:generate:postgres -w server
RUN npm run build

ENV NODE_ENV=production \
    PORT=4000 \
    SERVE_CLIENT=true \
    CLIENT_DIST=/app/client/dist \
    UPLOAD_DIR=/data/uploads

EXPOSE 4000
CMD ["sh", "-c", "npm run db:deploy:postgres -w server && npm start -w server"]
