# Builds and runs the ClinicQueue API (used by SnapDeploy).
FROM node:22-alpine
WORKDIR /app

# Install everything (TypeScript is needed to build)
COPY package.json package-lock.json ./
RUN npm ci

# Build, then remove the build-only packages
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

ENV NODE_ENV=production
ENV PORT=5000
EXPOSE 5000
CMD ["node", "dist/server.js"]
