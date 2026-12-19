'use strict';

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const {
  DEFAULT_USER_SEEDS,
  CATEGORIES,
  PRODUCTS,
  STATUSES,
  ORDERS,
} = require('../config/seedData');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'local-db.json');

function readDb() {
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  return JSON.parse(raw);
}

function writeDb(data) {
  fs.writeFileSync(DB_FILE, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function formatUserPublic(user) {
  return {
    UserID: user.UserID,
    FullName: user.FullName,
    Email: user.Email,
    Phone: user.Phone,
    Role: user.Role,
    CreatedAt: user.CreatedAt,
  };
}

function formatProduct(product, categoriesById) {
  const category = categoriesById.get(product.CategoryID);
  return {
    ProductID: product.ProductID,
    CategoryID: product.CategoryID,
    CategoryName: category ? category.CategoryName : null,
    Title: product.Title,
    Description: product.Description,
    Price: Number(product.Price),
    ImageURL: product.ImageURL,
    InStock: Boolean(product.InStock),
  };
}

function formatOrder(order, productsById, categoriesById, statusesById) {
  const product = productsById.get(order.ProductID);
  const category = product ? categoriesById.get(product.CategoryID) : null;
  const status = statusesById.get(order.StatusID);
  const unitPrice = product ? Number(product.Price) : 0;

  return {
    OrderID: order.OrderID,
    ProductID: order.ProductID,
    ProductTitle: product ? product.Title : null,
    CategoryName: category ? category.CategoryName : null,
    StatusID: order.StatusID,
    StatusName: status ? status.StatusName : null,
    UserID: order.UserID,
    ClientName: order.ClientName,
    ClientPhone: order.ClientPhone,
    Size: order.Size,
    Quantity: order.Quantity,
    UnitPrice: unitPrice,
    TotalPrice: Number((unitPrice * order.Quantity).toFixed(2)),
    PaymentMethod: order.PaymentMethod,
    OrderDate: order.OrderDate,
    Comment: order.Comment,
    CreatedAt: order.CreatedAt,
  };
}

function buildLookupMaps(db) {
  return {
    categoriesById: new Map(db.categories.map((c) => [c.CategoryID, c])),
    productsById: new Map(db.products.map((p) => [p.ProductID, p])),
    statusesById: new Map(db.statuses.map((s) => [s.StatusID, s])),
  };
}

async function init() {
  fs.mkdirSync(DATA_DIR, { recursive: true });

  if (!fs.existsSync(DB_FILE)) {
    const now = new Date().toISOString();
    const users = [];

    for (const seedUser of DEFAULT_USER_SEEDS) {
      const passwordHash = await bcrypt.hash(seedUser.DefaultPassword, 10);
      users.push({
        UserID: seedUser.UserID,
        FullName: seedUser.FullName,
        Email: seedUser.Email,
        Phone: seedUser.Phone,
        PasswordHash: passwordHash,
        Role: seedUser.Role,
        CreatedAt: now,
      });
    }

    const orders = ORDERS.map((order) => ({
      ...order,
      OrderDate: new Date(order.OrderDate).toISOString(),
      CreatedAt: now,
    }));

    const initialData = {
      categories: CATEGORIES.map((c) => ({ ...c })),
      products: PRODUCTS.map((p) => ({ ...p })),
      statuses: STATUSES.map((s) => ({ ...s })),
      users,
      orders,
      nextIds: {
        UserID: Math.max(...users.map((u) => u.UserID), 0) + 1,
        OrderID: Math.max(...orders.map((o) => o.OrderID), 0) + 1,
      },
    };

    writeDb(initialData);
  } else {
    readDb();
  }
}

async function getCategories() {
  const db = readDb();
  return [...db.categories]
    .sort((a, b) => a.CategoryID - b.CategoryID)
    .map((c) => ({ CategoryID: c.CategoryID, CategoryName: c.CategoryName }));
}

async function getProducts({ categoryId, search, onlyInStock } = {}) {
  const db = readDb();
  const { categoriesById } = buildLookupMaps(db);
  const searchLower =
    typeof search === 'string' && search.trim().length > 0
      ? search.trim().toLowerCase()
      : null;

  return db.products
    .map((product) => formatProduct(product, categoriesById))
    .filter((product) => {
      if (Number.isInteger(categoryId) && categoryId > 0 && product.CategoryID !== categoryId) {
        return false;
      }
      if (onlyInStock === true && product.InStock !== true) {
        return false;
      }
      if (searchLower) {
        const haystack = [
          product.Title || '',
          product.Description || '',
          product.CategoryName || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(searchLower)) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => a.ProductID - b.ProductID);
}

async function getProductById(productId) {
  const db = readDb();
  const product = db.products.find((p) => p.ProductID === productId);
  if (!product) {
    return null;
  }
  const { categoriesById } = buildLookupMaps(db);
  return formatProduct(product, categoriesById);
}

async function getStatuses() {
  const db = readDb();
  return [...db.statuses]
    .sort((a, b) => a.StatusID - b.StatusID)
    .map((s) => ({ StatusID: s.StatusID, StatusName: s.StatusName }));
}

async function getStatusById(statusId) {
  const db = readDb();
  const status = db.statuses.find((s) => s.StatusID === statusId);
  return status ? { StatusID: status.StatusID, StatusName: status.StatusName } : null;
}

async function getUserByEmail(email) {
  const db = readDb();
  const normalized = String(email).trim().toLowerCase();
  const user = db.users.find((u) => u.Email.toLowerCase() === normalized);
  return user ? { ...user } : null;
}

async function getUserById(userId) {
  const db = readDb();
  const user = db.users.find((u) => u.UserID === userId);
  return user ? formatUserPublic(user) : null;
}

async function createUser({ fullName, email, phone, passwordHash, role = 'client' }) {
  const db = readDb();
  const newUser = {
    UserID: db.nextIds.UserID++,
    FullName: fullName,
    Email: email,
    Phone: phone || null,
    PasswordHash: passwordHash,
    Role: role,
    CreatedAt: new Date().toISOString(),
  };

  db.users.push(newUser);
  writeDb(db);
  return formatUserPublic(newUser);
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
  const db = readDb();
  const parsedDate = orderDate instanceof Date ? orderDate : new Date(orderDate);

  const newOrder = {
    OrderID: db.nextIds.OrderID++,
    ProductID: productId,
    StatusID: 1,
    UserID: userId ?? null,
    ClientName: clientName,
    ClientPhone: clientPhone,
    Size: size,
    Quantity: quantity,
    PaymentMethod: paymentMethod,
    OrderDate: parsedDate.toISOString(),
    Comment: comment || null,
    CreatedAt: new Date().toISOString(),
  };

  db.orders.push(newOrder);
  writeDb(db);

  const { productsById, categoriesById, statusesById } = buildLookupMaps(db);
  return formatOrder(newOrder, productsById, categoriesById, statusesById);
}

async function getAllOrders() {
  const db = readDb();
  const { productsById, categoriesById, statusesById } = buildLookupMaps(db);

  return db.orders
    .map((order) => formatOrder(order, productsById, categoriesById, statusesById))
    .sort((a, b) => {
      const timeDiff = new Date(b.CreatedAt).getTime() - new Date(a.CreatedAt).getTime();
      if (timeDiff !== 0) {
        return timeDiff;
      }
      return b.OrderID - a.OrderID;
    });
}

async function updateOrderStatus(orderId, statusId) {
  const db = readDb();
  const order = db.orders.find((o) => o.OrderID === orderId);
  if (!order) {
    return null;
  }

  order.StatusID = statusId;
  writeDb(db);

  const { productsById, categoriesById, statusesById } = buildLookupMaps(db);
  return formatOrder(order, productsById, categoriesById, statusesById);
}

async function deleteOrder(orderId) {
  const db = readDb();
  const index = db.orders.findIndex((o) => o.OrderID === orderId);
  if (index === -1) {
    return false;
  }

  db.orders.splice(index, 1);
  writeDb(db);
  return true;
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
