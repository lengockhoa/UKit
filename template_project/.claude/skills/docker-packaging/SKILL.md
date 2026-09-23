---
name: docker-packaging
description: Containerization workflow for Dockerfile, .dockerignore, compose.yaml/docker-compose.yml, multi-stage builds, healthchecks, service dependencies, env handling, and runnable Docker packages. Use when asked to containerize an app, add or fix Docker/Compose, package a repo to run in Docker, or prepare local/dev/prod container workflows.
enabledByDefault: false
---

# Docker Packaging

Use this skill when the task is about:
- creating or fixing a `Dockerfile`
- adding `.dockerignore`
- creating or fixing `compose.yaml` / `docker-compose.yml`
- packaging an app so it runs locally or in deployment via Docker
- tightening container startup, healthchecks, env wiring, or dependency services

## Default workflow

1. Inspect the repo first:
   - runtime and package manager
   - real build/start commands
   - ports
   - env files / required variables
   - DB/cache/queue dependencies
   - generated build output vs source-run mode
2. Prefer the smallest reliable image and a multi-stage build.
3. Add `.dockerignore` whenever a Docker build is introduced.
4. Use Compose only when the app needs multiple services or the user explicitly asks for it.
5. Keep the generated package runnable with the repo’s actual commands; do not invent fake entrypoints.

## Build rules

- Prefer official runtime images unless the repo clearly needs something else.
- Separate dependency install, build, and runtime stages when the stack benefits from it.
- Keep runtime images free of dev-only tooling when possible.
- Prefer non-root runtime users when the base image already supports it cleanly.
- Copy manifests / lockfiles before source code to preserve dependency-layer cache.
- Respect the repo’s native package manager and lockfile.
- For frontend builds, serve the real built output; do not leave dev servers in production images unless the user explicitly wants a dev container.

## Compose rules

- Prefer `compose.yaml` for new files; preserve an existing `docker-compose.yml` if the repo already uses it.
- Add only the services the app truly needs.
- Use healthchecks when startup order matters.
- Wire service names, ports, and env variables consistently with the app config.
- Use named volumes only when persistence or local live-edit mounting is actually useful.
- Do not hardcode secrets; use `.env`, `env_file`, or placeholder variables.

## Verification

- Verify against repo reality:
  - build command
  - runtime command
  - exposed port
  - dependency services
- Prefer lightweight checks first:
  - `docker build`
  - `docker compose config`
  - targeted smoke command for the real app entry
- If UKit’s source-code index is available, use it first to find entrypoints, ports, config files, and related services before drafting Docker assets.
