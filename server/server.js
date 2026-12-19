'use strict';

require('dotenv').config();

const path = require('path');
const express = require('express');
const db = require('./db');
const authRoutes = require('./routes/auth');
const catalogRoutes = require('./routes/catalog');
const ordersRoutes = require('./routes/orders');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    dbMode: db.mode,
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api', catalogRoutes);
app.use('/api/orders', ordersRoutes);

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API-маршрут не найден.' });
});

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Некорректный формат JSON.' });
  }

  console.error('[Server Error]', err);
  return res.status(500).json({ error: 'Внутренняя ошибка сервера.' });
});

async function startServer() {
  try {
    await db.init();
    app.listen(PORT, () => {
      console.log(`OUTLINE server started on http://localhost:${PORT} (DB_MODE=${db.mode})`);
    });
  } catch (err) {
    console.error('Критическая ошибка запуска сервера или подключения к БД:', err.message);
    process.exit(1);
  }
}

startServer();
