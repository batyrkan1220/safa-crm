# Kaspi счета (Tole Payments)

Менеджер в карточке сделки нажимает **«Выставить счёт»** → клиенту приходит счёт в Kaspi.kz → статус в сделке и в отчёте
«Аналитика → Счета Kaspi» обновляется сам (вебхук + проверка).

## Переменные окружения (сервер, `/etc/safa-crm.env`)

| Переменная | Обязательна | Назначение |
|---|---|---|
| `TOLE_API_KEY` | да | `tole_sk_test_…` (песочница) или `tole_sk_live_…`. Нужны права на счета (invoice:create / invoice:read). |
| `TOLE_WEBHOOK_SECRET` | да | `whsec_…` endpoint-а `https://ucrm.kz/api/webhooks/tole` (события `payment.*`, `operation.*`). |
| `TOLE_CONNECTION_ID` | нет | Подключение по умолчанию; обычно задаётся компании в `/admin`. |
| `TOLE_API_URL`, `TOLE_TIMEOUT_MS` | нет | По умолчанию `https://api.tolepay.kz/v1`, 20000 мс. |

Ключи никогда не уходят в браузер и не пишутся в логи. После изменения: `systemctl restart safa-crm`.

## Включение для компании
`/admin` → компания → блок **«Kaspi счета (Tole)»** → вставить Connection ID (UUID подключения Kaspi этой компании в Tole) → «Включено» → Сохранить.

## Как устроено
- `lib/server/tole.ts` — адаптер: Bearer-ключ, `X-Tole-Connection-Id`, стабильный `Idempotency-Key = ucrm.invoice.<id>`,
  `202 in_progress` → опрос `GET /commands/{commandId}` по `Retry-After`, `202 outcome_unknown` → без повтора (сверка),
  повтор только для чтений (429/5xx/сеть, экспоненциально), таймауты, редактированные логи, проверка подписи вебхука.
- `lib/server/payments.ts` — домен: запись счёта до отправки, сверка по payment intent/command, событие в сделке, уведомление менеджеру при оплате.
- `app/api/payments/*` — создание/список/обновление/отчёт; `app/api/webhooks/tole` — вебхук (подпись по сырому телу, ±5 мин, дедупликация по `webhook-id`, запись до обработки).
- Таблицы: `payment_settings`, `payment_invoices`, `tole_webhook_events` (миграция `20261227000078_kaspi_invoices.sql`). Прямого доступа у клиентов нет.

## Тесты
```bash
npm test        # node --test tests/*.test.ts
```

## Проверка в песочнице (до боевого режима)
```bash
export TOLE_API_KEY=tole_sk_test_...      # не вставляйте ключ в чаты
export CONN=<sandbox-connection-uuid>
# 1) создать счёт
curl -sS https://api.tolepay.kz/v1/sandbox/invoices \
  -H "Authorization: Bearer $TOLE_API_KEY" -H "X-Tole-Connection-Id: $CONN" \
  -H "Content-Type: application/json" -H "Idempotency-Key: ucrm.smoke.$(date +%Y%m%d)" \
  -d '{"phoneNumber":"77001234567","amount":100,"comment":"uCRM smoke","externalOrderId":"ucrm-smoke"}'
# 2) пометить оплаченным (нужно право sandbox:simulate), PI = data.id из ответа
curl -sS -X POST https://api.tolepay.kz/v1/sandbox/payment-intents/$PI/simulate \
  -H "Authorization: Bearer $TOLE_API_KEY" -H "X-Tole-Connection-Id: $CONN" \
  -H "Content-Type: application/json" -d '{"status":"paid"}'
# 3) статус
curl -sS https://api.tolepay.kz/v1/sandbox/payment-intents/$PI \
  -H "Authorization: Bearer $TOLE_API_KEY" -H "X-Tole-Connection-Id: $CONN"
```
Повторный запуск с тем же `Idempotency-Key` и телом возвращает тот же счёт (`replayed`).
