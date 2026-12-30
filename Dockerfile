FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
COPY public ./public
COPY scripts/build-sw.ts ./scripts/build-sw.ts
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001 \
    DATABASE_PATH=/app/data/real.sqlite \
    PANEL_KEY_FILE=/app/keys/painel.key \
    TZ=America/Fortaleza \
    SIGFACIL_PROFILE=real \
    SIGFACIL_CREDENTIALS_FILE=/run/secrets/sigfacil-credentials.json \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
RUN ./node_modules/.bin/playwright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /app/data /app/keys \
    && chown node:node /app/data /app/keys
COPY --from=build /app/dist ./dist
COPY src/server ./src/server
COPY src/collector ./src/collector
COPY src/shared ./src/shared
COPY src/config ./src/config
COPY config/painel.json config/selectors.login.json config/selectors.sigfacil.json ./config/
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "--import", "tsx", "src/server/index.ts"]
