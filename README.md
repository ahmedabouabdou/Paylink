# PayLink

Bill-payment and wallet backend (NestJS + PostgreSQL). Year Work Project, Phase 1 foundation.

## Run it

```bash
cp .env.example .env
docker compose up --build
```

Then open <http://localhost:3000/health> — it returns `{"status":"ok","service":"paylink"}`.

## Develop

```bash
npm ci
npm run lint
npm run build
npm test
npm run test:cov
```

## Stack (declared in Phase 1, fixed afterwards)

- Language/framework: TypeScript, NestJS 10
- Database: PostgreSQL 16
- CI: GitHub Actions (lint, build, test + coverage, Docker build and compose smoke test)

## Docs

- `docs/requirements.md` — requirements pack
- `docs/design/` — PlantUML design pack
- `docs/prompt-log.md` — AI prompt log
