# Карточка для eloshkarev.ru

- **Название:** MetricStack — сквозная веб-аналитика магазина
- **Slug:** `metricstack`
- **Тип:** самостоятельный демонстрационный проект, не внедрение у клиента
- **Коротко:** Магазин и панель аналитики, где можно пройти покупку, увидеть путь визита и сверить структуру событий GA4, Метрики и GTM. Повтор оплаты не удваивает выручку, возврат изменяет чистую сумму.
- **Задача бизнеса:** Понять, совпадает ли то, что покупатель делает в магазине, с данными, на основании которых оценивают каналы и продажи.
- **Что сделано:** витрина, согласие, привязка тестовых UTM, журнал событий, воронка визитов, экономика заказа, разрез по товарам, отладчик payload. Покупки и возвраты работают как локальные тестовые сценарии. Сделан отдельный режим подключения тестовых SDK со вторым согласием, но внешние кабинеты не подключались.
- **Проверяемый результат:** тестовая покупка лампы даёт 2 490 ₽; повтор события не меняет выручку; полный возврат переводит выручку после возвратов в 0 ₽. Это проверка сценария, не бизнес-результат.
- **Стек:** HTML/CSS/JavaScript, Node.js, Playwright, GitHub Actions.
- **Демо:** https://s1lmn.github.io/metricstack/
- **Код:** https://github.com/s1lmn/metricstack
- **Обложка:** `evidence/dashboard-desktop.png`. Дополнительные кадры: `evidence/store-desktop.png`, `evidence/dashboard-mobile.png`.
- **Подпись к обложке:** «Панель MetricStack после тестовой покупки: выручка, визиты и воронка по шагам».
- **CTA:** «Пройти демо-заказ» / «Открыть исходный код».

## Short English copy

MetricStack is a working e-commerce analytics lab for tracing consented activity through an ordered funnel, inspecting GA4/GTM/Metrica payloads, and checking purchase retries and refunds. The store uses fictional products and local events. The public demo never loads vendor tags. An opt-in staging build supports operator-owned test counters; external receipt has not been verified.
