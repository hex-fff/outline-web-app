'use strict';

const express = require('express');
const db = require('../db');
const {
  authenticateOptional,
  authenticateRequired,
  requireAdmin,
} = require('../middleware/auth');
const { validateFullName, validateRuPhone } = require('../utils/validation');

const router = express.Router();

const ALLOWED_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'One Size'];
const ALLOWED_PAYMENT_METHODS = ['Картой при получении', 'Наличными при получении'];

function parsePositiveInt(value) {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const num = Number(value.trim());
    return Number.isSafeInteger(num) && num > 0 ? num : null;
  }
  return null;
}

router.post('/', authenticateOptional, async (req, res, next) => {
  try {
    const body = req.body || {};
    const details = {};

    const productId = parsePositiveInt(body.productId);
    if (!productId) {
      details.productId = 'Укажите корректный идентификатор товара.';
    }

    const nameCheck = validateFullName(body.clientName);
    if (!nameCheck.ok) {
      details.clientName = nameCheck.error;
    }

    const phoneCheck = validateRuPhone(body.clientPhone, { required: true });
    if (!phoneCheck.ok) {
      details.clientPhone = phoneCheck.error;
    }

    const clientName = nameCheck.normalized;
    const clientPhone = phoneCheck.normalized;

    const size = typeof body.size === 'string' ? body.size.trim() : '';
    if (!ALLOWED_SIZES.includes(size)) {
      details.size = `Размер должен быть одним из: ${ALLOWED_SIZES.join(', ')}.`;
    }

    let quantity = 1;
    if (body.quantity !== undefined && body.quantity !== null && body.quantity !== '') {
      const parsedQuantity = parsePositiveInt(body.quantity);
      if (!parsedQuantity || parsedQuantity > 10) {
        details.quantity = 'Количество должно быть целым числом от 1 до 10.';
      } else {
        quantity = parsedQuantity;
      }
    }

    let paymentMethod = 'Картой при получении';
    if (
      body.paymentMethod !== undefined &&
      body.paymentMethod !== null &&
      body.paymentMethod !== ''
    ) {
      const trimmedMethod =
        typeof body.paymentMethod === 'string' ? body.paymentMethod.trim() : '';
      if (!ALLOWED_PAYMENT_METHODS.includes(trimmedMethod)) {
        details.paymentMethod = `Способ оплаты должен быть одним из: ${ALLOWED_PAYMENT_METHODS.join(', ')}.`;
      } else {
        paymentMethod = trimmedMethod;
      }
    }

    let parsedDate = null;
    if (typeof body.orderDate === 'string' && body.orderDate.trim().length > 0) {
      parsedDate = new Date(body.orderDate.trim());
    } else if (body.orderDate instanceof Date) {
      parsedDate = body.orderDate;
    }

    if (!parsedDate || Number.isNaN(parsedDate.getTime())) {
      details.orderDate = 'Укажите корректную дату и время самовывоза.';
    } else if (parsedDate.getTime() < Date.now() - 60 * 1000) {
      details.orderDate = 'Дата и время самовывоза не могут быть в прошлом.';
    }

    let comment = null;
    if (body.comment !== undefined && body.comment !== null) {
      if (typeof body.comment !== 'string') {
        details.comment = 'Комментарий должен быть строкой.';
      } else {
        const trimmedComment = body.comment.trim();
        if (trimmedComment.length > 500) {
          details.comment = 'Комментарий не должен превышать 500 символов.';
        } else if (trimmedComment.length > 0) {
          comment = trimmedComment;
        }
      }
    }

    if (Object.keys(details).length > 0) {
      const firstError =
        details.productId ||
        details.size ||
        details.quantity ||
        details.orderDate ||
        details.clientName ||
        details.clientPhone ||
        details.paymentMethod ||
        details.comment ||
        'Проверьте корректность данных заказа.';
      return res.status(400).json({
        error: firstError,
        details,
      });
    }

    const product = await db.getProductById(productId);
    if (!product) {
      return res.status(404).json({ error: 'Выбранный товар не найден.' });
    }
    if (!product.InStock) {
      return res.status(400).json({ error: 'Выбранный товар временно отсутствует в наличии.' });
    }
    if (product.CategoryName === 'Аксессуары' && size !== 'One Size') {
      return res.status(400).json({
        error: 'Для аксессуаров доступен только размер One Size.',
        details: { size: 'Для аксессуаров доступен только размер One Size.' },
      });
    }
    if (product.CategoryName !== 'Аксессуары' && size === 'One Size') {
      return res.status(400).json({
        error: 'Выберите размер одежды: XS, S, M, L или XL.',
        details: { size: 'Выберите размер одежды: XS, S, M, L или XL.' },
      });
    }

    const order = await db.createOrder({
      productId,
      userId: req.user ? req.user.userId : null,
      clientName,
      clientPhone,
      size,
      quantity,
      paymentMethod,
      orderDate: parsedDate,
      comment,
    });

    return res.status(201).json({
      message: 'Заказ успешно оформлен.',
      order,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/', authenticateRequired, requireAdmin, async (req, res, next) => {
  try {
    const orders = await db.getAllOrders();
    return res.json(orders);
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/status', authenticateRequired, requireAdmin, async (req, res, next) => {
  try {
    const orderId = parsePositiveInt(req.params.id);
    const statusId = parsePositiveInt(req.body ? req.body.statusId : undefined);

    if (!orderId || !statusId) {
      return res.status(400).json({
        error: 'Укажите корректные идентификаторы заказа и статуса.',
      });
    }

    const status = await db.getStatusById(statusId);
    if (!status) {
      return res.status(400).json({ error: 'Указанный статус не существует.' });
    }

    const order = await db.updateOrderStatus(orderId, statusId);
    if (!order) {
      return res.status(404).json({ error: 'Заказ не найден.' });
    }

    return res.json({
      message: 'Статус заказа обновлён.',
      order,
    });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', authenticateRequired, requireAdmin, async (req, res, next) => {
  try {
    const orderId = parsePositiveInt(req.params.id);
    if (!orderId) {
      return res.status(400).json({ error: 'Некорректный идентификатор заказа.' });
    }

    const deleted = await db.deleteOrder(orderId);
    if (!deleted) {
      return res.status(404).json({ error: 'Заказ не найден.' });
    }

    return res.json({
      message: 'Заказ удалён.',
      orderId,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
