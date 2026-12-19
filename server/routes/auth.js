'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { signToken, authenticateRequired } = require('../middleware/auth');

const {
  validateFullName,
  validateEmail,
  validateRuPhone,
  validatePassword,
} = require('../utils/validation');

const router = express.Router();

router.post('/register', async (req, res, next) => {
  try {
    const body = req.body || {};
    const nameCheck = validateFullName(body.fullName);
    const emailCheck = validateEmail(body.email);
    const phoneCheck = validateRuPhone(body.phone, { required: false });
    const passwordCheck = validatePassword(body.password);

    const details = {};
    if (!nameCheck.ok) {
      details.fullName = nameCheck.error;
    }
    if (!emailCheck.ok) {
      details.email = emailCheck.error;
    }
    if (!phoneCheck.ok) {
      details.phone = phoneCheck.error;
    }
    if (!passwordCheck.ok) {
      details.password = passwordCheck.error;
    }

    if (Object.keys(details).length > 0) {
      const firstError =
        details.fullName ||
        details.email ||
        details.phone ||
        details.password ||
        'Проверьте корректность данных регистрации.';
      return res.status(400).json({
        error: firstError,
        details,
      });
    }

    const email = emailCheck.normalized;
    const existingUser = await db.getUserByEmail(email);
    if (existingUser) {
      return res.status(409).json({
        error: 'Пользователь с таким email уже зарегистрирован.',
      });
    }

    const passwordHash = await bcrypt.hash(String(body.password), 10);
    const user = await db.createUser({
      fullName: nameCheck.normalized,
      email,
      phone: phoneCheck.normalized || null,
      passwordHash,
      role: 'client',
    });

    const token = signToken(user);
    return res.status(201).json({ token, user });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const body = req.body || {};
    const emailCheck = validateEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';

    if (!emailCheck.ok || !password) {
      const details = {};
      if (!emailCheck.ok) {
        details.email = emailCheck.error;
      }
      if (!password) {
        details.password = 'Введите пароль.';
      }
      return res.status(400).json({
        error: details.email || details.password || 'Укажите email и пароль.',
        details,
      });
    }

    const userRecord = await db.getUserByEmail(emailCheck.normalized);
    if (!userRecord) {
      return res.status(401).json({ error: 'Неверный email или пароль.' });
    }

    const isPasswordValid = await bcrypt.compare(password, userRecord.PasswordHash);
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Неверный email или пароль.' });
    }

    const { PasswordHash, ...user } = userRecord;
    const token = signToken(user);

    return res.json({ token, user });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', authenticateRequired, async (req, res, next) => {
  try {
    const user = await db.getUserById(req.user.userId);
    if (!user) {
      return res.status(401).json({ error: 'Требуется авторизация.' });
    }

    return res.json({ user });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
