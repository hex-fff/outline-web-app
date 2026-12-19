-- =============================================================================
-- Проект: OUTLINE — минималистичный веб-магазин одежды с самовывозом
-- Этап 1: Создание базы данных, схемы таблиц (3НФ) и тестовых данных
-- СУБД: Microsoft SQL Server (T-SQL)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Создание базы данных и переключение контекста
-- -----------------------------------------------------------------------------
IF DB_ID(N'OutlineStore') IS NULL
BEGIN
    CREATE DATABASE [OutlineStore];
END;
GO

USE [OutlineStore];
GO

-- -----------------------------------------------------------------------------
-- 2. Очистка таблиц (в обратном порядке зависимостей внешних ключей)
-- -----------------------------------------------------------------------------
DROP TABLE IF EXISTS dbo.Orders;
DROP TABLE IF EXISTS dbo.Products;
DROP TABLE IF EXISTS dbo.Users;
DROP TABLE IF EXISTS dbo.Statuses;
DROP TABLE IF EXISTS dbo.Categories;
GO

-- -----------------------------------------------------------------------------
-- 3. Создание таблиц (DDL)
-- -----------------------------------------------------------------------------

-- Таблица 1: Категории товаров
CREATE TABLE dbo.Categories (
    CategoryID   INT IDENTITY(1,1) NOT NULL,
    CategoryName NVARCHAR(100)     NOT NULL,
    CONSTRAINT PK_Categories PRIMARY KEY (CategoryID),
    CONSTRAINT UQ_Categories_CategoryName UNIQUE (CategoryName)
);

-- Таблица 2: Каталог одежды
CREATE TABLE dbo.Products (
    ProductID   INT IDENTITY(1,1) NOT NULL,
    CategoryID  INT               NOT NULL,
    Title       NVARCHAR(150)     NOT NULL,
    Description NVARCHAR(500)     NULL,
    Price       DECIMAL(10, 2)    NOT NULL,
    ImageURL    NVARCHAR(255)     NULL,
    InStock     BIT               NOT NULL CONSTRAINT DF_Products_InStock DEFAULT (1),
    CONSTRAINT PK_Products PRIMARY KEY (ProductID),
    CONSTRAINT FK_Products_Categories FOREIGN KEY (CategoryID) REFERENCES dbo.Categories(CategoryID) ON DELETE NO ACTION,
    CONSTRAINT CK_Products_Price CHECK (Price >= 0)
);

-- Таблица 3: Справочник статусов заказов
CREATE TABLE dbo.Statuses (
    StatusID   INT IDENTITY(1,1) NOT NULL,
    StatusName NVARCHAR(50)      NOT NULL,
    CONSTRAINT PK_Statuses PRIMARY KEY (StatusID),
    CONSTRAINT UQ_Statuses_StatusName UNIQUE (StatusName)
);

-- Таблица 4: Учётные записи клиентов и администратора
CREATE TABLE dbo.Users (
    UserID       INT IDENTITY(1,1) NOT NULL,
    FullName     NVARCHAR(100)     NOT NULL,
    Email        NVARCHAR(120)     NOT NULL,
    Phone        VARCHAR(20)       NULL,
    PasswordHash NVARCHAR(255)     NOT NULL,
    Role         NVARCHAR(20)      NOT NULL CONSTRAINT DF_Users_Role DEFAULT (N'client'),
    CreatedAt    DATETIME          NOT NULL CONSTRAINT DF_Users_CreatedAt DEFAULT (GETDATE()),
    CONSTRAINT PK_Users PRIMARY KEY (UserID),
    CONSTRAINT UQ_Users_Email UNIQUE (Email),
    CONSTRAINT CK_Users_Role CHECK (Role IN (N'client', N'admin'))
);

-- Таблица 5: Заказы на самовывоз
CREATE TABLE dbo.Orders (
    OrderID       INT IDENTITY(1,1) NOT NULL,
    ProductID     INT               NOT NULL,
    StatusID      INT               NOT NULL CONSTRAINT DF_Orders_StatusID DEFAULT (1),
    UserID        INT               NULL,
    ClientName    NVARCHAR(100)     NOT NULL,
    ClientPhone   VARCHAR(20)       NOT NULL,
    Size          NVARCHAR(20)      NOT NULL,
    Quantity      INT               NOT NULL CONSTRAINT DF_Orders_Quantity DEFAULT (1),
    PaymentMethod NVARCHAR(50)      NOT NULL CONSTRAINT DF_Orders_PaymentMethod DEFAULT (N'Картой при получении'),
    OrderDate     DATETIME          NOT NULL,
    Comment       NVARCHAR(500)     NULL,
    CreatedAt     DATETIME          NOT NULL CONSTRAINT DF_Orders_CreatedAt DEFAULT (GETDATE()),
    CONSTRAINT PK_Orders PRIMARY KEY (OrderID),
    CONSTRAINT FK_Orders_Products FOREIGN KEY (ProductID) REFERENCES dbo.Products(ProductID) ON DELETE NO ACTION,
    CONSTRAINT FK_Orders_Statuses FOREIGN KEY (StatusID) REFERENCES dbo.Statuses(StatusID) ON DELETE NO ACTION,
    CONSTRAINT FK_Orders_Users FOREIGN KEY (UserID) REFERENCES dbo.Users(UserID) ON DELETE SET NULL,
    CONSTRAINT CK_Orders_Size CHECK (Size IN (N'XS', N'S', N'M', N'L', N'XL', N'One Size')),
    CONSTRAINT CK_Orders_Quantity CHECK (Quantity > 0),
    CONSTRAINT CK_Orders_PaymentMethod CHECK (PaymentMethod IN (N'Картой при получении', N'Наличными при получении'))
);
GO

-- -----------------------------------------------------------------------------
-- 4. Наполнение тестовыми данными (DML)
-- -----------------------------------------------------------------------------

-- Категории товаров (ID: 1..3)
INSERT INTO dbo.Categories (CategoryName)
VALUES
    (N'Верхняя одежда'),
    (N'База'),
    (N'Аксессуары');

-- Товары каталога (ID: 1..8)
INSERT INTO dbo.Products (CategoryID, Title, Description, Price, ImageURL, InStock)
VALUES
    (1, N'Пальто-кокон Wool 01', N'Минималистичное однобортное пальто-кокон свободного силуэта из плотной итальянской шерсти с кашемиром.', 24990.00, N'/images/item-1.jpg', 1),
    (1, N'Структурный тренч Shell', N'Укороченный водоотталкивающий тренч с рукавом реглан, потайной застёжкой и съёмным поясом.', 18490.00, N'/images/item-2.jpg', 1),
    (1, N'Укороченный пуховик Matte', N'Укороченный пуховик объёмного кроя из матовой мембраны с воротником-стойкой и карманами с клапанами.', 19900.00, N'/images/item-3.jpg', 0),
    (2, N'Оверсайз худи Heavy 480', N'Объёмное худи на молнии из плотного хлопкового футера 480 г/м² с двойным капюшоном на шнурках.', 8990.00, N'/images/item-4.jpg', 1),
    (2, N'Лонгслив архитектурного кроя', N'Базовый лонгслив графитового оттенка из плотного хлопкового джерси со спущенной линией плеча.', 4590.00, N'/images/item-5.jpg', 1),
    (2, N'Прямые брюки со складками', N'Классические прямые брюки из плотной костюмной шерсти с защипами у пояса, стрелками и средней посадкой.', 9490.00, N'/images/item-6.jpg', 1),
    (3, N'Шарф из мериноса Wide', N'Широкий минималистичный шарф из мягкой мериносовой шерсти в фактурной вязке в холодном сером оттенке.', 4990.00, N'/images/item-7.jpg', 1),
    (3, N'Кожаная сумка-тоут Form', N'Вместительная структурная сумка из матовой зернистой кожи на молнии с удлинёнными ручками — вмещает ноутбук до 14".', 14500.00, N'/images/item-8.jpg', 1);

-- Статусы заказов (ID: 1..4)
INSERT INTO dbo.Statuses (StatusName)
VALUES
    (N'Новый'),
    (N'Готов к выдаче'),
    (N'Выдан'),
    (N'Отменён');

-- Пользователи (ID: 1..2)
-- Примечание: реальные bcrypt-хеши паролей будут подставлены/обновлены скриптом инициализации бэкенда на Этапе 2.
INSERT INTO dbo.Users (FullName, Email, Phone, PasswordHash, Role)
VALUES
    (N'Администратор OUTLINE', N'admin@outline.store', '+7 (999) 000-00-01', N'SEED_PLACEHOLDER_ADMIN_HASH', N'admin'),
    (N'Алексей Соколов', N'client@outline.store', '+7 (999) 123-45-67', N'SEED_PLACEHOLDER_CLIENT_HASH', N'client');

-- Заказы на самовывоз (ID: 1..6)
INSERT INTO dbo.Orders (ProductID, StatusID, UserID, ClientName, ClientPhone, Size, Quantity, PaymentMethod, OrderDate, Comment)
VALUES
    (1, 1, 2, N'Алексей Соколов', '+7 (999) 123-45-67', N'L', 1, N'Картой при получении', '2026-12-20T15:00:00', N'Хочу примерить перед оплатой.'),
    (4, 2, NULL, N'Мария Волкова', '+7 (916) 452-88-10', N'M', 1, N'Картой при получении', '2026-12-19T18:30:00', N'Заберу после работы.'),
    (8, 3, 2, N'Алексей Соколов', '+7 (999) 123-45-67', N'One Size', 1, N'Наличными при получении', '2026-12-14T13:00:00', NULL),
    (3, 4, NULL, N'Дмитрий Орлов', '+7 (925) 701-33-29', N'XL', 1, N'Картой при получении', '2026-12-15T12:00:00', N'Не подошёл размер при примерке.'),
    (6, 1, NULL, N'Екатерина Белова', '+7 (903) 554-19-02', N'S', 2, N'Картой при получении', '2026-12-21T16:00:00', N'Упакуйте, пожалуйста, в фирменный пакет.'),
    (7, 2, NULL, N'Иван Морозов', '+7 (985) 310-44-75', N'One Size', 1, N'Наличными при получении', '2026-12-18T19:00:00', N'Подарочная упаковка не требуется.');
GO

-- -----------------------------------------------------------------------------
-- 5. Демонстрационные запросы (для ручного выполнения в SSMS)
-- -----------------------------------------------------------------------------
/*
-- 1. Запрос для 3-й страницы (Админка): все заказы с деталями товара, категорией и статусом
SELECT
    o.OrderID,
    o.ClientName,
    o.ClientPhone,
    p.Title AS ProductTitle,
    c.CategoryName,
    o.Size,
    o.Quantity,
    p.Price * o.Quantity AS TotalPrice,
    o.PaymentMethod,
    o.OrderDate,
    o.Comment,
    s.StatusName,
    o.CreatedAt
FROM dbo.Orders AS o
INNER JOIN dbo.Products AS p ON o.ProductID = p.ProductID
INNER JOIN dbo.Categories AS c ON p.CategoryID = c.CategoryID
INNER JOIN dbo.Statuses AS s ON o.StatusID = s.StatusID
ORDER BY o.CreatedAt DESC;

-- 2. Запрос для 1-й страницы (Каталог с фильтрацией): товары в наличии из категории "База"
SELECT
    p.ProductID,
    p.Title,
    p.Description,
    p.Price,
    p.ImageURL,
    p.InStock,
    c.CategoryName
FROM dbo.Products AS p
INNER JOIN dbo.Categories AS c ON p.CategoryID = c.CategoryID
WHERE c.CategoryName = N'База'
  AND p.InStock = 1;

-- 3. Запрос для 3-й страницы (Смена статуса): перевод заказа 1 в статус "Готов к выдаче"
UPDATE dbo.Orders SET StatusID = 2 WHERE OrderID = 1;

-- 4. Запрос для 3-й страницы (Удаление заказа): удаление отменённого заказа 4
DELETE FROM dbo.Orders WHERE OrderID = 4;
*/

