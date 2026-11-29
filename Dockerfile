# Stage 1: Build environment
FROM node:20.18.0-alpine3.20 AS builder

WORKDIR /app

# Install dependencies using pinned lockfile
COPY package.json package-lock.json ./
RUN npm ci

# Copy source and configuration
COPY tsconfig.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src

# Typecheck and build production bundle
RUN npm run build

# Optional conversation model gateway (no credentials in the image)
FROM node:20.18.0-alpine3.20 AS interpreter
RUN apk add --no-cache espeak-ng
WORKDIR /app
COPY --chown=node:node server ./server
USER node
EXPOSE 3001
CMD ["node", "server/interpreter.mjs"]

# Stage 2: Production runtime with non-root Nginx
FROM nginxinc/nginx-unprivileged:1.27.2-alpine AS runner

USER nginx

# Custom unprivileged Nginx configuration and security headers
COPY security-headers.conf /etc/nginx/security-headers.conf
COPY nginx.conf /etc/nginx/nginx.conf

# Copy production static assets
COPY --from=builder /app/dist /usr/share/nginx/html

# Expose non-root port 3000
EXPOSE 3000

# Healthcheck
HEALTHCHECK --interval=10s --timeout=3s --start-period=3s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1

CMD ["nginx", "-g", "daemon off;"]
