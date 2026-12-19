'use strict';

const EMAIL_STRICT_REGEX =
  /^[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,12}$/;
const NAME_ALLOWED_REGEX = /^[а-яА-ЯёЁa-zA-Z\s-]+$/;
const EXAMPLE_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.ru',
  'example.org',
  'example.net',
  'test.com',
  'test.ru',
  'invalid',
  'localhost',
]);
const EXAMPLE_EXACT_EMAILS = new Set([
  'name@example.com',
  'user@example.com',
  'email@example.com',
  'alexey@mail.ru',
  'test@mail.ru',
  'example@mail.ru',
]);
const FAKE_RU_NATIONAL_PHONES = new Set([
  '9000000000',
  '9123456789',
  '9876543210',
  '9111111111',
  '9999999999',
]);

function extractPhoneDigits(raw) {
  return String(raw || '').replace(/\D/g, '');
}

function validateRuPhone(raw, { required = false } = {}) {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) {
    if (required) {
      return {
        ok: false,
        normalized: '',
        error: 'Укажите номер телефона в формате +7 (9XX) XXX-XX-XX.',
      };
    }
    return { ok: true, normalized: '', error: '' };
  }

  let digits = extractPhoneDigits(trimmed);
  if (digits.length === 11 && digits.startsWith('8')) {
    digits = `7${digits.slice(1)}`;
  }

  if (digits.length !== 11 || !digits.startsWith('7')) {
    return {
      ok: false,
      normalized: '',
      error:
        'Введите корректный российский номер из 11 цифр: +7 (9XX) XXX-XX-XX.',
    };
  }

  const nat = digits.slice(1);
  const hasRepeatingPattern =
    /^(\d)\1{9}$/.test(nat) ||
    /(\d)\1{6,}/.test(nat) ||
    FAKE_RU_NATIONAL_PHONES.has(nat);

  if (!/^9\d{9}$/.test(nat) || hasRepeatingPattern) {
    return {
      ok: false,
      normalized: '',
      error:
        'Похоже, номер указан некорректно. Введите настоящий мобильный номер: +7 (9XX) XXX-XX-XX.',
    };
  }

  const normalized = `+7 (${nat.slice(0, 3)}) ${nat.slice(3, 6)}-${nat.slice(6, 8)}-${nat.slice(8, 10)}`;
  return { ok: true, normalized, error: '' };
}

function validateEmail(raw) {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) {
    return { ok: false, normalized: '', error: 'Укажите email.' };
  }
  if (
    trimmed.length > 120 ||
    /\s/.test(trimmed) ||
    /[а-яА-ЯёЁ]/.test(trimmed) ||
    /\.\./.test(trimmed) ||
    !EMAIL_STRICT_REGEX.test(trimmed)
  ) {
    return {
      ok: false,
      normalized: '',
      error: 'Укажите корректный email (например, name@example.com).',
    };
  }

  const normalized = trimmed.toLowerCase();
  const domain = normalized.split('@')[1] || '';
  if (
    EXAMPLE_EXACT_EMAILS.has(normalized) ||
    EXAMPLE_EMAIL_DOMAINS.has(domain) ||
    domain.endsWith('.example')
  ) {
    return {
      ok: false,
      normalized: '',
      error: 'Это почта из примера — укажите свой email.',
    };
  }

  return { ok: true, normalized, error: '' };
}

function validateFullName(raw) {
  const cleaned =
    typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  const letters = cleaned.match(/[а-яА-ЯёЁa-zA-Z]/g) || [];
  if (
    cleaned.length < 2 ||
    cleaned.length > 80 ||
    !NAME_ALLOWED_REGEX.test(cleaned) ||
    letters.length < 2
  ) {
    return {
      ok: false,
      normalized: '',
      error:
        'Укажите имя буквами (от 2 символов, без цифр и лишних символов).',
    };
  }
  return { ok: true, normalized: cleaned, error: '' };
}

function validatePassword(raw) {
  const password = typeof raw === 'string' ? raw : '';
  if (password.trim().length < 6 || password.length > 100) {
    return {
      ok: false,
      error: 'Пароль должен содержать минимум 6 символов.',
    };
  }
  return { ok: true, error: '' };
}

module.exports = {
  extractPhoneDigits,
  validateRuPhone,
  validateEmail,
  validateFullName,
  validatePassword,
};
