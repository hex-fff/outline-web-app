# OUTLINE — веб-магазин минималистичной одежды с самовывозом

Учебный проект (ПМ.01): каталог одежды, оформление заказа на самовывоз и панель администратора.

## Стек

- Frontend: HTML5, CSS3 (Design Tokens, Grid/Flexbox, Liquid Glass), нативный ES6+ JavaScript
- Backend: Node.js, Express (CommonJS), `bcryptjs`, `jsonwebtoken`, `dotenv`
- БД: Microsoft SQL Server (`mssql` / SSMS) и локальный JSON-репозиторий (`DB_MODE=local`)

## Быстрый старт (локальный режим разработки)

1. Установите зависимости: `npm install`
2. Скопируйте `.env.example` в `.env` (по умолчанию `DB_MODE=local`, `PORT=3000`).
3. Запустите сервер: `npm start`
4. Откройте в браузере: `http://localhost:3000`

## Переключение на Microsoft SQL Server (Windows / SSMS)

1. Откройте `database/database.sql` в SQL Server Management Studio (SSMS) и выполните скрипт целиком — будет создана БД `OutlineStore`, 5 таблиц (3НФ), тестовые категории, товары, статусы, заказы и учётные записи.
2. В файле `.env` переключите режим и укажите параметры подключения MS SQL Server:
   ```env
   DB_MODE=mssql
   DB_HOST=localhost
   DB_PORT=1433
   DB_INSTANCE=
   DB_NAME=OutlineStore
   DB_USER=sa
   DB_PASSWORD=YourStrongPassword123!
   DB_ENCRYPT=false
   DB_TRUST_SERVER_CERTIFICATE=true
   ```
   *(Для именованного экземпляра вроде `SQLEXPRESS` укажите `DB_INSTANCE=SQLEXPRESS`; `DB_TRUST_SERVER_CERTIFICATE=true` обязателен для локального SQL Server без SSL-сертификата.)*
3. Запустите `npm start` — при старте `server/db/mssqlRepository.js` автоматически заменит заглушки хешей у сидовых аккаунтов на реальные `bcryptjs`-хеши.

## Тестовые учётные записи

- Администратор: `admin@outline.store` / `admin123`
- Покупатель: `client@outline.store` / `client123`
