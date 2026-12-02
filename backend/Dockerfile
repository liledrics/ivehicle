# Ảnh chạy backend iVehicle (API + /console + /field). Node chạy thẳng TypeScript (type stripping), không có bước build.
# Build từ thư mục backend/:  docker build -t ivehicle-api .
FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY migrations ./migrations
COPY public ./public
COPY scripts ./scripts
USER node
EXPOSE 8080
# Migration tự chạy khi khởi động (src/server.ts).
CMD ["node", "src/server.ts"]
