'use strict';

const sql = require('mssql');
const bcrypt = require('bcryptjs');
const { DEFAULT_USER_SEEDS } = require('../config/seedData');

let pool = null;

function getPool() {
  if (!pool) {
    throw new Error('Пул подключений MS SQL Server не инициализирован.');
  }
  return pool;
}

function buildSqlConfig() {
  const instanceName = (process.env.DB_INSTANCE || '').trim();
  const config = {
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    server: process.env.DB_HOST || process.env.DB_SERVER || 'localhost',
    database: process.env.DB_NAME || process.env.DB_DATABASE || 'OutlineStore',
    options: {
      encrypt: process.env.DB_ENCRYPT === 'true',
      trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE !== 'false',
    },
  };

  if (instanceName) {
    config.options.instanceName = instanceName;
  } else {
    config.port = Number(process.env.DB_PORT) || 1433;
  }

  return config;
}

function mapProductRow(row) {
  return {
    ProductID: row.ProductID,
    CategoryID: row.CategoryID,
    CategoryName: row.CategoryName,
    Title: row.Title,
    Description: row.Description,
    Price: Number(row.Price),
    ImageURL: row.ImageURL,
    InStock: Boolean(row.InStock),
  };
}

function mapOrderRow(row) {
  return {
    OrderID: row.OrderID,
    ProductID: row.ProductID,
    ProductTitle: row.ProductTitle,
    CategoryName: row.CategoryName,
    StatusID: row.StatusID,
    StatusName: row.StatusName,
    UserID: row.UserID,
    ClientName: row.ClientName,
    ClientPhone: row.ClientPhone,
    Size: row.Size,
    Quantity: row.Quantity,
    UnitPrice: Number(row.UnitPrice),
    TotalPrice: Number(row.TotalPrice),
    PaymentMethod: row.PaymentMethod,
    OrderDate: row.OrderDate,
    Comment: row.Comment,
    CreatedAt: row.CreatedAt,
  };
}

const ORDER_SELECT_SQL = `
  SELECT
    o.OrderID,
    o.ProductID,
    p.Title AS ProductTitle,
    c.CategoryName,
    o.StatusID,
    s.StatusName,
    o.UserID,
    o.ClientName,
    o.ClientPhone,
    o.Size,
    o.Quantity,
    p.Price AS UnitPrice,
    p.Price * o.Quantity AS TotalPrice,
    o.PaymentMethod,
    o.OrderDate,
    o.Comment,
    o.CreatedAt
  FROM dbo.Orders AS o
  INNER JOIN dbo.Products AS p ON o.ProductID = p.ProductID
  INNER JOIN dbo.Categories AS c ON p.CategoryID = c.CategoryID
  INNER JOIN dbo.Statuses AS s ON o.StatusID = s.StatusID
`;

async function getOrderById(orderId) {
  const result = await getPool()
    .request()
    .input('OrderID', sql.Int, orderId)
    .query(`${ORDER_SELECT_SQL} WHERE o.OrderID = @OrderID;`);

  if (result.recordset.length === 0) {
    return null;
  }
  return mapOrderRow(result.recordset[0]);
}

async function seedDefaultPasswords() {
  for (const seedUser of DEFAULT_USER_SEEDS) {
    const existing = await getPool()
      .request()
      .input('Email', sql.NVarChar(120), seedUser.Email)
      .query('SELECT UserID, PasswordHash FROM dbo.Users WHERE LOWER(Email) = LOWER(@Email);');

    if (
      existing.recordset.length > 0 &&
      existing.recordset[0].PasswordHash === seedUser.PlaceholderHash
    ) {
      const passwordHash = await bcrypt.hash(seedUser.DefaultPassword, 10);
      await getPool()
        .request()
        .input('UserID', sql.Int, existing.recordset[0].UserID)
        .input('PasswordHash', sql.NVarChar(255), passwordHash)
        .query('UPDATE dbo.Users SET PasswordHash = @PasswordHash WHERE UserID = @UserID;');
    }
  }
}

async function init() {
  const config = buildSqlConfig();
  pool = await sql.connect(config);
  await seedDefaultPasswords();
}

async function getCategories() {
  const result = await getPool()
    .request()
    .query('SELECT CategoryID, CategoryName FROM dbo.Categories ORDER BY CategoryID ASC;');
  return result.recordset;
}

async function getProducts({ categoryId, search, onlyInStock } = {}) {
  const request = getPool().request();
  const conditions = [];

  if (Number.isInteger(categoryId) && categoryId > 0) {
    request.input('CategoryID', sql.Int, categoryId);
    conditions.push('p.CategoryID = @CategoryID');
  }

  if (typeof search === 'string' && search.trim().length > 0) {
    const escapedSearch = search.trim().replace(/[\\%_[\]]/g, '\\$&');
    request.input('Search', sql.NVarChar(200), `%${escapedSearch}%`);
    conditions.push(
      "(p.Title LIKE @Search ESCAPE '\\' OR p.Description LIKE @Search ESCAPE '\\' OR c.CategoryName LIKE @Search ESCAPE '\\')"
    );
  }

  if (onlyInStock === true) {
    conditions.push('p.InStock = 1');
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const query = `
    SELECT
      p.ProductID,
      p.CategoryID,
      c.CategoryName,
      p.Title,
      p.Description,
      p.Price,
      p.ImageURL,
      p.InStock
    FROM dbo.Products AS p
    INNER JOIN dbo.Categories AS c ON p.CategoryID = c.CategoryID
    ${whereClause}
    ORDER BY p.ProductID ASC;
  `;

  const result = await request.query(query);
  return result.recordset.map(mapProductRow);
}

async function getProductById(productId) {
  const result = await getPool()
    .request()
    .input('ProductID', sql.Int, productId)
    .query(`
      SELECT
        p.ProductID,
        p.CategoryID,
        c.CategoryName,
        p.Title,
        p.Description,
        p.Price,
        p.ImageURL,
        p.InStock
      FROM dbo.Products AS p
      INNER JOIN dbo.Categories AS c ON p.CategoryID = c.CategoryID
      WHERE p.ProductID = @ProductID;
    `);

  if (result.recordset.length === 0) {
    return null;
  }
  return mapProductRow(result.recordset[0]);
}

async function getStatuses() {
  const result = await getPool()
    .request()
    .query('SELECT StatusID, StatusName FROM dbo.Statuses ORDER BY StatusID ASC;');
  return result.recordset;
}

async function getStatusById(statusId) {
  const result = await getPool()
    .request()
    .input('StatusID', sql.Int, statusId)
    .query('SELECT StatusID, StatusName FROM dbo.Statuses WHERE StatusID = @StatusID;');

  return result.recordset.length > 0 ? result.recordset[0] : null;
}

async function getUserByEmail(email) {
  const result = await getPool()
    .request()
    .input('Email', sql.NVarChar(120), String(email).trim())
    .query(`
      SELECT UserID, FullName, Email, Phone, PasswordHash, Role, CreatedAt
      FROM dbo.Users
      WHERE LOWER(Email) = LOWER(@Email);
    `);

  return result.recordset.length > 0 ? result.recordset[0] : null;
}

async function getUserById(userId) {
  const result = await getPool()
    .request()
    .input('UserID', sql.Int, userId)
    .query(`
      SELECT UserID, FullName, Email, Phone, Role, CreatedAt
      FROM dbo.Users
      WHERE UserID = @UserID;
    `);

  return result.recordset.length > 0 ? result.recordset[0] : null;
}

async function createUser({ fullName, email, phone, passwordHash, role = 'client' }) {
  const result = await getPool()
    .request()
    .input('FullName', sql.NVarChar(100), fullName)
    .input('Email', sql.NVarChar(120), email)
    .input('Phone', sql.VarChar(20), phone || null)
    .input('PasswordHash', sql.NVarChar(255), passwordHash)
    .input('Role', sql.NVarChar(20), role)
    .query(`
      INSERT INTO dbo.Users (FullName, Email, Phone, PasswordHash, Role)
      OUTPUT
        INSERTED.UserID,
        INSERTED.FullName,
        INSERTED.Email,
        INSERTED.Phone,
        INSERTED.Role,
        INSERTED.CreatedAt
      VALUES (@FullName, @Email, @Phone, @PasswordHash, @Role);
    `);

  return result.recordset[0];
}

async function createOrder({
  productId,
  userId,
  clientName,
  clientPhone,
  size,
  quantity,
  paymentMethod,
  orderDate,
  comment,
}) {
  const parsedDate = orderDate instanceof Date ? orderDate : new Date(orderDate);

  const result = await getPool()
    .request()
    .input('ProductID', sql.Int, productId)
    .input('StatusID', sql.Int, 1)
    .input('UserID', sql.Int, userId ?? null)
    .input('ClientName', sql.NVarChar(100), clientName)
    .input('ClientPhone', sql.VarChar(20), clientPhone)
    .input('Size', sql.NVarChar(20), size)
    .input('Quantity', sql.Int, quantity)
    .input('PaymentMethod', sql.NVarChar(50), paymentMethod)
    .input('OrderDate', sql.DateTime, parsedDate)
    .input('Comment', sql.NVarChar(500), comment || null)
    .query(`
      INSERT INTO dbo.Orders (
        ProductID, StatusID, UserID, ClientName, ClientPhone,
        Size, Quantity, PaymentMethod, OrderDate, Comment
      )
      OUTPUT INSERTED.OrderID
      VALUES (
        @ProductID, @StatusID, @UserID, @ClientName, @ClientPhone,
        @Size, @Quantity, @PaymentMethod, @OrderDate, @Comment
      );
    `);

  const newOrderId = result.recordset[0].OrderID;
  return getOrderById(newOrderId);
}

async function getAllOrders() {
  const result = await getPool()
    .request()
    .query(`${ORDER_SELECT_SQL} ORDER BY o.CreatedAt DESC, o.OrderID DESC;`);

  return result.recordset.map(mapOrderRow);
}

async function updateOrderStatus(orderId, statusId) {
  const result = await getPool()
    .request()
    .input('OrderID', sql.Int, orderId)
    .input('StatusID', sql.Int, statusId)
    .query('UPDATE dbo.Orders SET StatusID = @StatusID WHERE OrderID = @OrderID;');

  if (result.rowsAffected[0] === 0) {
    return null;
  }
  return getOrderById(orderId);
}

async function deleteOrder(orderId) {
  const result = await getPool()
    .request()
    .input('OrderID', sql.Int, orderId)
    .query('DELETE FROM dbo.Orders WHERE OrderID = @OrderID;');

  return result.rowsAffected[0] > 0;
}

module.exports = {
  init,
  getCategories,
  getProducts,
  getProductById,
  getStatuses,
  getStatusById,
  getUserByEmail,
  getUserById,
  createUser,
  createOrder,
  getAllOrders,
  updateOrderStatus,
  deleteOrder,
};
