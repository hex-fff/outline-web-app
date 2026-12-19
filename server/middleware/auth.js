'use strict';

const jwt = require('jsonwebtoken');

const JWT_EXPIRES_IN = '7d';

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('Переменная окружения JWT_SECRET не задана.');
  }
  return secret;
}

function signToken(user) {
  return jwt.sign(
    {
      userId: user.UserID,
      email: user.Email,
      role: user.Role,
    },
    getJwtSecret(),
    { expiresIn: JWT_EXPIRES_IN }
  );
}

function extractBearerToken(req) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string') {
    return null;
  }
  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1].trim()) {
    return null;
  }
  return parts[1].trim();
}

function authenticateOptional(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    req.user = null;
    return next();
  }

  try {
    req.user = jwt.verify(token, getJwtSecret());
  } catch (err) {
    req.user = null;
  }

  return next();
}

function authenticateRequired(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Требуется авторизация.' });
  }

  try {
    req.user = jwt.verify(token, getJwtSecret());
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Требуется авторизация.' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Доступ разрешён только администратору.' });
  }
  return next();
}

module.exports = {
  signToken,
  authenticateOptional,
  authenticateRequired,
  requireAdmin,
};
