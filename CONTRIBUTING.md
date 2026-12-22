# Contributing

1. `npm ci`, then `npm run db:migrate:local && npm run dev` (optional local demo: `npm run seed:demo`).
2. Keep changes small. Business rules go in `src/domain` or `src/services`; routes only validate,
   call and answer.
3. Before opening a pull request: `npm run check && npm test && npm run test:e2e`, and for the
   courier app `flutter analyze && flutter test` in `apps/courier`.
4. A new route needs an entry in `openapi.yaml` (a test enforces it). A new interface text needs
   English, Portuguese and Spanish.
5. A schema change starts in `src/db/schema.ts`, then `npm run db:generate`.

Production files stay under 300 lines, without `any`, `@ts-ignore`, `console.log` or TODOs.
