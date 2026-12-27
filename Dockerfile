FROM node:26.15.1-alpine AS build
WORKDIR /app
# The app reads VITE_API_BASE_URL only (src/lib/config.ts); Vite inlines it at build time.
ARG VITE_API_BASE_URL=/api
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:alpine AS runtime
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
# The CSP must allow the API the bundle calls: nothing extra for a same-origin '/api', the
# http(s) and ws(s) origin for an absolute URL.
ARG VITE_API_BASE_URL=/api
RUN origin=$(printf '%s' "$VITE_API_BASE_URL" | grep -oE '^https?://[^/]+' || true); \
    ws=$(printf '%s' "$origin" | sed 's/^http/ws/'); \
    sed -i "s|__API_SRC__|$origin $ws|" /etc/nginx/conf.d/default.conf
EXPOSE 80
# 127.0.0.1, not localhost: alpine resolves localhost to ::1 first, but nginx
# listens on IPv4 only (listen 80;) -> the probe would fail and mark the
# container unhealthy even though the site is served correctly.
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1/ || exit 1
