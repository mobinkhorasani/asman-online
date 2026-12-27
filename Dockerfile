FROM node:24-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

COPY launcher.cjs online.cjs ./
COPY src ./src
COPY ui ./ui
COPY modules ./modules
COPY booking ./booking
COPY scripts ./scripts
COPY seed ./seed

ENV NODE_ENV=production
ENV ASMAN_ONLINE=1
ENV ASMAN_COOKIE_SECURE=1
ENV ASMAN_DATA_DIR=/tmp/asman-data
ENV PORT=80
EXPOSE 80
CMD ["node", "online.cjs"]
