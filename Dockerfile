# 1. Install everything and compile. The full image has the OpenSSL that Prisma's migration tool needs.
FROM node:24 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# 2. Runs once before the app: brings the database tables up to date, then stops.
FROM build AS migrate
CMD ["npx", "prisma", "migrate", "deploy"]

# 3. What actually runs: only the compiled code and the packages it needs, as a non-root user.
FROM node:24-slim AS app
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
# Prisma's client lists its command line tool as optional, so leave that out as well.
RUN npm ci --omit=dev --omit=optional && npm cache clean --force
COPY --from=build /app/dist ./dist
# The demo photos and posts. The answer key is left out by .dockerignore.
COPY data ./data
USER node
EXPOSE 3000
CMD ["node", "dist/src/server.js"]
