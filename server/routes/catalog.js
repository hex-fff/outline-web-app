'use strict';

const express = require('express');
const db = require('../db');

const router = express.Router();

router.get('/categories', async (req, res, next) => {
  try {
    const categories = await db.getCategories();
    return res.json(categories);
  } catch (err) {
    return next(err);
  }
});

router.get('/products', async (req, res, next) => {
  try {
    let categoryId;
    if (req.query.categoryId !== undefined && req.query.categoryId !== '') {
      const parsed = Number(req.query.categoryId);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        return res.status(400).json({ error: 'Некорректный идентификатор категории.' });
      }
      categoryId = parsed;
    }

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const onlyInStock =
      req.query.onlyInStock === 'true' || req.query.onlyInStock === '1';

    const products = await db.getProducts({
      categoryId,
      search: search || undefined,
      onlyInStock,
    });

    return res.json(products);
  } catch (err) {
    return next(err);
  }
});

router.get('/statuses', async (req, res, next) => {
  try {
    const statuses = await db.getStatuses();
    return res.json(statuses);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
