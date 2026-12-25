# ОмскВкус и ИртышБерег

Рабочая область содержит два отдельных приложения: бронирование базы отдыха «ИртышБерег» и доставка «ОмскВкус».

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/irtyshbereg-booking` — гостевая витрина и CRM бронирований
- `artifacts/omskvkus-delivery` — меню, корзина, кухня, курьер и панель владельца
- `artifacts/api-server` — общий Express API; маршруты обоих продуктов остаются раздельными
- `lib/api-spec/openapi.yaml` — источник API-контрактов и сгенерированных клиентских хуков
- `lib/db/src/schema` — PostgreSQL-схемы, включая отдельные таблицы `food_*` для доставки

## Architecture decisions

- Заказы «ОмскВкус» используют PostgreSQL, когда настроен `DATABASE_URL`, и localStorage в локальном демо-режиме.
- Сервер сам рассчитывает цены, доставку, скидку самовывоза и списание бонусов; клиент не задаёт итог заказа.
- Сотрудники «ОмскВкус» входят через отдельную подписанную cookie-сессию; незаданный пароль закрывает панели.
- Схемы приложения «ИртышБерег» и «ОмскВкус» хранятся раздельно и не должны мигрировать друг друга.

## Product

- «ИртышБерег»: бронирование домиков и бань, счета для компаний, CRM и обработка броней.
- «ОмскВкус»: оформление заказов доставки по Омску, производственный экран кухни, маршруты курьера и аналитика владельца.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

- `pnpm --filter @workspace/db run push` применяется только к базе разработки; production-схема меняется через публикацию.
- Для серверных панелей «ОмскВкус» необходимы `ADMIN_PASSWORD` и `SESSION_SECRET`; без них доступ должен оставаться закрытым.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
