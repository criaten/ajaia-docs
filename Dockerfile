# Ajaia Docs - container image for Hugging Face Spaces (Docker SDK).
# Spaces expects the app on port 7860 and a non-root user.
FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PORT=7860 \
    DATABASE_FILE=/tmp/ajaia/ajaia.db

WORKDIR /app

# better-sqlite3 ships prebuilt binaries; the toolchain is here only as a fallback
# for platforms where no prebuild matches.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

RUN mkdir -p /tmp/ajaia && chown -R node:node /tmp/ajaia
USER node

EXPOSE 7860
CMD ["node", "src/server.js"]
