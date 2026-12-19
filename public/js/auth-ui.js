'use strict';

(() => {
  const EMAIL_STRICT_REGEX =
    /^[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,12}$/;
  const NAME_ALLOWED_REGEX = /^[а-яА-ЯёЁa-zA-Z\s-]+$/;
  const ALERT_SPAM_COOLDOWN_MS = 700;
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

  let modalRoot = null;
  let authDialogEl = null;
  let authScrollEl = null;
  let authBodyEl = null;
  let authGhostLabelEl = null;
  let activeTab = 'login';
  let toastContainer = null;

  let authAnimToken = 0;
  let authModalOpen = false;
  let authTimers = [];
  let authRafId = null;
  let authBodyResizeObserver = null;
  let activeOriginEl = null;
  let previousFocusedEl = null;
  let scrollbarLocked = false;
  let tabPanelTimer = null;
  let tabFocusTimer = null;
  let tabAnimationCleanup = null;
  let heightSyncTimer = null;

  const alertStates = new WeakMap();
  const fieldNudgeMeta = new WeakMap();

  function extractPhoneDigits(raw) {
    return String(raw || '').replace(/\D/g, '');
  }

  function formatRuPhoneValue(rawValue, options = {}) {
    const { prevValue = '', isDeleting = false } = options;
    const rawStr = String(rawValue || '');
    let digits = extractPhoneDigits(rawStr);

    if (!digits) {
      return '';
    }

    if (
      isDeleting &&
      (digits === '7' || digits === '8') &&
      /^\+?[78][\s()-]*$/.test(rawStr)
    ) {
      return '';
    }

    if (isDeleting && prevValue) {
      const prevDigits = extractPhoneDigits(prevValue);
      if (
        digits === prevDigits &&
        prevValue.length > rawStr.length &&
        digits.length > 1
      ) {
        digits = digits.slice(0, -1);
      }
    }

    if (digits.startsWith('8')) {
      digits = `7${digits.slice(1)}`;
    } else if (!digits.startsWith('7')) {
      digits = `7${digits}`;
    }

    digits = digits.slice(0, 11);
    const nat = digits.slice(1);

    if (nat.length === 0) {
      return isDeleting ? '' : '+7 (';
    }
    if (nat.length <= 3) {
      return `+7 (${nat}`;
    }
    if (nat.length <= 6) {
      return `+7 (${nat.slice(0, 3)}) ${nat.slice(3)}`;
    }
    if (nat.length <= 8) {
      return `+7 (${nat.slice(0, 3)}) ${nat.slice(3, 6)}-${nat.slice(6)}`;
    }
    return `+7 (${nat.slice(0, 3)}) ${nat.slice(3, 6)}-${nat.slice(6, 8)}-${nat.slice(8, 10)}`;
  }

  function attachRuPhoneMask(inputEl) {
    if (!inputEl) {
      return { sync() {} };
    }

    let prevValue = inputEl.value || '';

    const countDigitsBeforePos = (str, pos) => {
      let count = 0;
      for (let i = 0; i < Math.min(pos, str.length); i += 1) {
        if (/\d/.test(str[i])) {
          count += 1;
        }
      }
      return count;
    };

    const caretPosForDigitIndex = (formatted, targetDigits) => {
      if (targetDigits <= 0) {
        return formatted.length;
      }
      let seen = 0;
      for (let i = 0; i < formatted.length; i += 1) {
        if (/\d/.test(formatted[i])) {
          seen += 1;
          if (seen >= targetDigits) {
            return i + 1;
          }
        }
      }
      return formatted.length;
    };

    const onInput = (e) => {
      const raw = inputEl.value;
      const inputType = e && typeof e.inputType === 'string' ? e.inputType : '';
      const isDeleting =
        inputType.startsWith('delete') ||
        (!inputType && raw.length < prevValue.length);
      const selStart =
        typeof inputEl.selectionStart === 'number'
          ? inputEl.selectionStart
          : raw.length;
      const wasAtEnd = selStart >= raw.length;
      const digitsBeforeCaret = countDigitsBeforePos(raw, selStart);

      const formatted = formatRuPhoneValue(raw, {
        prevValue,
        isDeleting,
      });

      if (inputEl.value !== formatted) {
        inputEl.value = formatted;
        if (document.activeElement === inputEl && formatted.length > 0) {
          const nextCaret = wasAtEnd
            ? formatted.length
            : caretPosForDigitIndex(formatted, digitsBeforeCaret);
          try {
            inputEl.setSelectionRange(nextCaret, nextCaret);
          } catch (err) {
            // Ignore selection errors on unsupported input types
          }
        }
      }

      prevValue = inputEl.value;
    };

    inputEl.addEventListener('input', onInput);

    const form = inputEl.closest('form');
    if (form) {
      form.addEventListener('reset', () => {
        prevValue = '';
      });
    }

    return {
      sync() {
        prevValue = inputEl.value || '';
      },
    };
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

  function getAlertTimestamp() {
    return typeof performance !== 'undefined' &&
      typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  }

  function getAlertState(slotEl) {
    let state = alertStates.get(slotEl);
    if (!state) {
      state = {
        lastMessage: '',
        lastAckAt: 0,
        ackTimer: null,
        openRafId: null,
        swapTimer: null,
      };
      alertStates.set(slotEl, state);
    }
    return state;
  }

  function clearAlertTransientTimers(state, slotEl) {
    if (state.ackTimer !== null) {
      clearTimeout(state.ackTimer);
      state.ackTimer = null;
    }
    if (state.openRafId !== null) {
      cancelAnimationFrame(state.openRafId);
      state.openRafId = null;
    }
    if (state.swapTimer !== null) {
      clearTimeout(state.swapTimer);
      state.swapTimer = null;
    }
    const textEl = slotEl && slotEl.querySelector('.liquid-alert-text');
    if (textEl) {
      textEl.classList.remove('is-text-swapping');
    }
  }

  function markFieldInvalid(fieldEl, { focus = false, nudge = true } = {}) {
    if (!fieldEl) {
      return;
    }
    fieldEl.classList.add('is-field-invalid');
    const now = getAlertTimestamp();
    let meta = fieldNudgeMeta.get(fieldEl);
    if (!meta) {
      meta = { timer: null, lastNudgeAt: 0 };
      fieldNudgeMeta.set(fieldEl, meta);
    }

    if (nudge && now - meta.lastNudgeAt >= ALERT_SPAM_COOLDOWN_MS) {
      meta.lastNudgeAt = now;
      if (meta.timer !== null) {
        clearTimeout(meta.timer);
      }
      fieldEl.classList.remove('is-field-nudging');
      void fieldEl.offsetWidth;
      fieldEl.classList.add('is-field-nudging');
      meta.timer = setTimeout(() => {
        meta.timer = null;
        fieldEl.classList.remove('is-field-nudging');
      }, 260);
    }
    if (focus && typeof fieldEl.focus === 'function') {
      fieldEl.focus({ preventScroll: true });
    }
  }

  function clearFieldInvalid(fieldEl) {
    if (!fieldEl) {
      return;
    }
    const meta = fieldNudgeMeta.get(fieldEl);
    if (meta && meta.timer !== null) {
      clearTimeout(meta.timer);
      meta.timer = null;
    }
    fieldEl.classList.remove('is-field-invalid', 'is-field-nudging');
  }

  function renderLiquidAlertMarkup(textId, slotId) {
    return `
      <div class="liquid-alert-slot" id="${slotId}" aria-live="polite" aria-atomic="true" aria-hidden="true">
        <div class="liquid-alert-clip">
          <div class="liquid-alert-pill" role="alert">
            <div class="liquid-alert-content">
              <span class="liquid-alert-icon" aria-hidden="true">
                <svg viewBox="0 0 16 16" fill="none">
                  <path d="M8 4.25V8.75" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
                  <circle cx="8" cy="11.5" r="0.95" fill="currentColor"/>
                </svg>
              </span>
              <span class="liquid-alert-text" id="${textId}"></span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function showLiquidAlert(slotEl, message, { onHeightChange } = {}) {
    if (!slotEl) {
      return { opened: false, throttled: false, changed: false };
    }
    const nextMessage = String(message || '');
    const state = getAlertState(slotEl);
    const textEl = slotEl.querySelector('.liquid-alert-text');
    const isOpen =
      slotEl.classList.contains('is-visible') || state.openRafId !== null;
    const now = getAlertTimestamp();

    // Идемпотентный отклик при повторной ошибке с тем же текстом (строгий 700ms кулдаун)
    if (isOpen && nextMessage === state.lastMessage) {
      if (now - state.lastAckAt < ALERT_SPAM_COOLDOWN_MS) {
        return { opened: false, throttled: true, changed: false };
      }
      state.lastAckAt = now;
      if (state.ackTimer !== null) {
        clearTimeout(state.ackTimer);
      }
      slotEl.classList.remove('is-alert-ack');
      void slotEl.offsetWidth;
      slotEl.classList.add('is-alert-ack');
      state.ackTimer = setTimeout(() => {
        state.ackTimer = null;
        slotEl.classList.remove('is-alert-ack');
      }, 220);
      return { opened: false, throttled: false, changed: false };
    }

    // Плашка открыта, но изменился текст ошибки -> чистая смена текста без закрытия стекла
    if (isOpen && nextMessage !== state.lastMessage) {
      state.lastMessage = nextMessage;
      state.lastAckAt = now;
      if (state.swapTimer !== null) {
        clearTimeout(state.swapTimer);
        state.swapTimer = null;
      }
      slotEl.classList.remove('is-alert-ack');

      if (!textEl || prefersReducedMotion() || state.openRafId !== null) {
        if (textEl) {
          textEl.classList.remove('is-text-swapping');
          textEl.textContent = nextMessage;
        }
        if (typeof onHeightChange === 'function') {
          onHeightChange();
        }
        return { opened: false, throttled: false, changed: true };
      }

      textEl.classList.add('is-text-swapping');
      state.swapTimer = setTimeout(() => {
        state.swapTimer = null;
        if (!slotEl.classList.contains('is-visible')) {
          textEl.classList.remove('is-text-swapping');
          return;
        }
        textEl.textContent = nextMessage;
        textEl.classList.remove('is-text-swapping');
        if (typeof onHeightChange === 'function') {
          onHeightChange();
        }
      }, 110);
      return { opened: false, throttled: false, changed: true };
    }

    // Первичное появление из скрытого состояния через clip-path
    clearAlertTransientTimers(state, slotEl);
    slotEl.classList.remove('is-alert-ack');
    if (textEl) {
      textEl.textContent = nextMessage;
    }
    state.lastMessage = nextMessage;
    state.lastAckAt = now;

    slotEl.hidden = false;
    slotEl.setAttribute('aria-hidden', 'false');
    void slotEl.offsetHeight;
    state.openRafId = requestAnimationFrame(() => {
      state.openRafId = null;
      slotEl.classList.add('is-visible');
      if (typeof onHeightChange === 'function') {
        onHeightChange();
      }
    });
    return { opened: true, throttled: false, changed: true };
  }

  function hideLiquidAlert(slotEl) {
    if (!slotEl) {
      return;
    }
    const state = getAlertState(slotEl);
    clearAlertTransientTimers(state, slotEl);
    state.lastMessage = '';
    state.lastAckAt = 0;
    slotEl.classList.remove('is-visible', 'is-alert-ack');
    slotEl.setAttribute('aria-hidden', 'true');
  }

  function highlightActiveNav() {
    const path = window.location.pathname || '/';
    let activeKey = null;

    if (path === '/' || path.endsWith('/index.html')) {
      activeKey = 'catalog';
    } else if (path.endsWith('/order.html')) {
      activeKey = 'order';
    } else if (path.endsWith('/admin.html')) {
      activeKey = 'admin';
    }

    document.querySelectorAll('.nav-link[data-nav]').forEach((link) => {
      link.classList.toggle('is-active', link.dataset.nav === activeKey);
    });
  }

  function initHeaderScrollState() {
    const header = document.querySelector('.site-header');
    if (!header) {
      return;
    }

    let rafId = null;
    const updateScrolled = () => {
      rafId = null;
      header.classList.toggle('is-scrolled', window.scrollY > 12);
    };

    const onScroll = () => {
      if (rafId !== null) {
        return;
      }
      rafId = requestAnimationFrame(updateScrolled);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pageshow', updateScrolled);
    updateScrolled();
  }

  function initAdaptiveHeaderGlass() {
    const header = document.querySelector('.site-header');
    if (!header) {
      return;
    }

    const darkSections = Array.from(
      new Set(
        document.querySelectorAll(
          '#philosophy, [data-dark-section], [data-header-theme="dark"]'
        )
      )
    );

    if (darkSections.length === 0) {
      header.classList.remove('is-over-dark');
      return;
    }

    let rafId = null;

    const update = () => {
      rafId = null;
      const headerH = header.getBoundingClientRect().height || 68;
      const probeY = headerH * 0.5;
      const isOverDark = darkSections.some((darkSection) => {
        const rect = darkSection.getBoundingClientRect();
        return rect.top <= probeY && rect.bottom >= probeY;
      });
      header.classList.toggle('is-over-dark', isOverDark);
    };

    const schedule = () => {
      if (rafId !== null) {
        return;
      }
      rafId = requestAnimationFrame(update);
    };

    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('pageshow', update);
    update();
  }

  function getUserDisplayMeta(user) {
    const fullName = String(user.FullName || user.Email || 'Аккаунт').trim();
    const parts = fullName.split(/\s+/).filter(Boolean);

    const initials =
      parts.length >= 2
        ? (parts[0][0] + parts[1][0]).toUpperCase()
        : fullName.slice(0, 2).toUpperCase();

    let shortName = parts[0] || fullName;
    if (user.Role === 'admin' && fullName === 'Администратор OUTLINE') {
      shortName = 'OUTLINE';
    } else if (
      user.Role === 'admin' &&
      parts[0] &&
      parts[0].toLowerCase() === 'администратор'
    ) {
      shortName = 'Админ';
    }

    return { fullName, initials, shortName };
  }

  function ensureToastContainer() {
    if (toastContainer && document.body.contains(toastContainer)) {
      return toastContainer;
    }
    toastContainer = document.createElement('div');
    toastContainer.className = 'toast-container';
    toastContainer.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastContainer);
    return toastContainer;
  }

  function showToast(message, type = 'info') {
    const container = ensureToastContainer();
    const safeType = ['success', 'error', 'info'].includes(type) ? type : 'info';

    const toast = document.createElement('div');
    toast.className = `toast toast-${safeType}`;
    toast.setAttribute('role', 'status');

    const dot = document.createElement('span');
    dot.className = 'toast-dot';

    const text = document.createElement('span');
    text.className = 'toast-text';
    text.textContent = String(message || '');

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast-close';
    closeBtn.setAttribute('aria-label', 'Закрыть уведомление');
    closeBtn.textContent = '×';

    const removeToast = () => {
      toast.classList.remove('is-visible');
      setTimeout(() => {
        if (toast.parentNode) {
          toast.parentNode.removeChild(toast);
        }
      }, 240);
    };

    closeBtn.addEventListener('click', removeToast);

    toast.appendChild(dot);
    toast.appendChild(text);
    toast.appendChild(closeBtn);
    container.appendChild(toast);

    requestAnimationFrame(() => {
      toast.classList.add('is-visible');
    });

    setTimeout(removeToast, 4000);
  }

  function buildAuthSlotNode(user, isDesktop, animateUserPill = false) {
    if (!user) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-primary btn-sm';
      btn.dataset.openAuth = 'login';
      btn.textContent = 'Войти';
      return btn;
    }

    const { fullName, initials, shortName } = getUserDisplayMeta(user);

    const pill = document.createElement('div');
    pill.className = animateUserPill ? 'user-pill is-entering' : 'user-pill';
    pill.title = fullName;

    const avatar = document.createElement('span');
    avatar.className = 'user-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = initials;
    pill.appendChild(avatar);

    const nameSpan = document.createElement('span');
    nameSpan.className = 'user-pill-name';
    nameSpan.textContent = shortName;
    pill.appendChild(nameSpan);

    if (user.Role === 'admin') {
      const badge = document.createElement('span');
      badge.className = 'user-role-badge';
      badge.textContent = 'Admin';
      pill.appendChild(badge);
    }

    const logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.className = 'btn btn-ghost btn-sm';
    logoutBtn.dataset.action = 'logout';
    if (isDesktop) {
      logoutBtn.id = 'logout-btn';
    }
    logoutBtn.textContent = 'Выйти';
    pill.appendChild(logoutBtn);

    return pill;
  }

  function syncAdminOnlyElements(user) {
    const isAdmin = Boolean(user && user.Role === 'admin');
    document.querySelectorAll('[data-admin-only]').forEach((el) => {
      el.hidden = !isAdmin;
    });
  }

  function clearAllMorphHidden(exceptEl = null) {
    document
      .querySelectorAll('[data-open-auth].is-auth-morph-hidden')
      .forEach((btn) => {
        if (btn !== exceptEl) {
          btn.classList.remove('is-auth-morph-hidden');
        }
      });
  }

  function renderAuthSlot(options = {}) {
    const { animateUserPill = false } = options;
    const user = window.OutlineAPI ? window.OutlineAPI.getUser() : null;
    const desktopSlot = document.getElementById('auth-header-slot');
    const mobileSlot = document.getElementById('mobile-auth-slot');

    syncAdminOnlyElements(user);

    if (!authModalOpen) {
      clearAllMorphHidden();
    }

    if (desktopSlot) {
      desktopSlot.innerHTML = '';
      desktopSlot.appendChild(buildAuthSlotNode(user, true, animateUserPill));
    }

    if (mobileSlot) {
      mobileSlot.innerHTML = '';
      mobileSlot.appendChild(buildAuthSlotNode(user, false, animateUserPill));
    }
  }

  function prefersReducedMotion() {
    return Boolean(
      window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function addAuthTimer(callback, delay) {
    const id = setTimeout(callback, delay);
    authTimers.push(id);
    return id;
  }

  function clearTabChoreographyTimers() {
    if (tabPanelTimer !== null) {
      clearTimeout(tabPanelTimer);
      tabPanelTimer = null;
    }
    if (tabFocusTimer !== null) {
      clearTimeout(tabFocusTimer);
      tabFocusTimer = null;
    }
    if (tabAnimationCleanup) {
      tabAnimationCleanup();
      tabAnimationCleanup = null;
    }
  }

  function clearAuthTimers() {
    authTimers.forEach((id) => clearTimeout(id));
    authTimers = [];
    clearTabChoreographyTimers();
    if (heightSyncTimer !== null) {
      clearTimeout(heightSyncTimer);
      heightSyncTimer = null;
    }
    if (authRafId !== null) {
      cancelAnimationFrame(authRafId);
      authRafId = null;
    }
  }

  function disconnectBodyResizeObserver() {
    if (authBodyResizeObserver) {
      authBodyResizeObserver.disconnect();
      authBodyResizeObserver = null;
    }
  }

  function getAuthModalBounds() {
    const targetW = Math.min(440, window.innerWidth - 24);
    const maxH = Math.max(280, window.innerHeight - 32);
    return { targetW, maxH };
  }

  function measureAuthTargetHeight(maxH) {
    if (!authBodyEl) {
      return 420;
    }
    let bodyH = Math.ceil(authBodyEl.scrollHeight);
    const visibleForm = authBodyEl.querySelector('.auth-form:not([hidden])');
    if (visibleForm) {
      visibleForm.querySelectorAll('.liquid-alert-slot').forEach((slot) => {
        const pill = slot.querySelector('.liquid-alert-pill');
        if (!pill) {
          return;
        }
        const curMargin =
          parseFloat(window.getComputedStyle(slot).marginBottom) || 0;
        const curOccupied = slot.offsetHeight + curMargin + 15;
        const targetOccupied = slot.classList.contains('is-visible')
          ? Math.ceil(pill.offsetHeight) + 14
          : 0;
        bodyH += targetOccupied - curOccupied;
      });
    }
    return Math.min(Math.max(220, Math.ceil(bodyH)), maxH);
  }

  function syncAuthDialogSize() {
    if (!modalRoot || modalRoot.hidden || !authBodyEl) {
      return;
    }
    const { targetW, maxH } = getAuthModalBounds();
    modalRoot.style.setProperty('--morph-target-w', `${targetW}px`);
    const targetH = measureAuthTargetHeight(maxH);
    modalRoot.style.setProperty('--morph-target-h', `${targetH}px`);
  }

  function connectBodyResizeObserver(token) {
    disconnectBodyResizeObserver();
    if (typeof ResizeObserver !== 'function' || !authBodyEl) {
      return;
    }
    authBodyResizeObserver = new ResizeObserver(() => {
      if (
        token !== authAnimToken ||
        !authModalOpen ||
        !modalRoot ||
        modalRoot.hidden
      ) {
        return;
      }
      syncAuthDialogSize();
    });
    authBodyResizeObserver.observe(authBodyEl);
    authBodyResizeObserver.observe(modalRoot);
  }

  function handleAuthModalWheel(e) {
    if (!modalRoot || modalRoot.hidden || !authModalOpen) {
      return;
    }
    const scrollEl = authScrollEl || modalRoot.querySelector('#auth-modal-scroll');
    if (
      scrollEl &&
      scrollEl.contains(e.target) &&
      scrollEl.scrollHeight > scrollEl.clientHeight + 1
    ) {
      const atTop = scrollEl.scrollTop <= 0 && e.deltaY < 0;
      const atBottom =
        scrollEl.scrollTop + scrollEl.clientHeight >=
          scrollEl.scrollHeight - 1 && e.deltaY > 0;
      if (!atTop && !atBottom) {
        return;
      }
    }
    e.preventDefault();
  }

  function handleAuthModalTouchMove(e) {
    if (!modalRoot || modalRoot.hidden || !authModalOpen) {
      return;
    }
    const scrollEl = authScrollEl || modalRoot.querySelector('#auth-modal-scroll');
    if (
      scrollEl &&
      scrollEl.contains(e.target) &&
      scrollEl.scrollHeight > scrollEl.clientHeight + 1
    ) {
      return;
    }
    e.preventDefault();
  }

  function lockScrollWithCompensation() {
    if (scrollbarLocked) {
      return;
    }
    const scrollbarW = Math.max(
      0,
      window.innerWidth - document.documentElement.clientWidth
    );
    const header = document.querySelector('.site-header');
    if (scrollbarW > 0) {
      document.body.style.paddingRight = `${scrollbarW}px`;
      if (header && window.getComputedStyle(header).position === 'fixed') {
        header.style.paddingRight = `${scrollbarW}px`;
      }
    }
    document.body.classList.add('modal-open');
    scrollbarLocked = true;
  }

  function unlockScrollCompensation() {
    const hasOtherModal =
      document.querySelector('#quick-view-drawer.is-open') ||
      document.querySelector('#delete-confirm-modal.is-open');
    if (!hasOtherModal) {
      document.body.classList.remove('modal-open');
    }
    document.body.style.paddingRight = '';
    const header = document.querySelector('.site-header');
    if (header) {
      header.style.paddingRight = '';
    }
    scrollbarLocked = false;
  }

  function isElementVisibleForMorph(el) {
    if (!el || !el.isConnected) {
      return false;
    }
    const mobileNav = el.closest('#main-nav');
    if (
      mobileNav &&
      window.innerWidth <= 768 &&
      !mobileNav.classList.contains('is-open')
    ) {
      return false;
    }
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.bottom >= -20 &&
      rect.top <= window.innerHeight + 20 &&
      rect.right >= -20 &&
      rect.left <= window.innerWidth + 20
    );
  }

  function resolveOriginButton(triggerEl) {
    if (triggerEl && isElementVisibleForMorph(triggerEl)) {
      return triggerEl;
    }
    if (!triggerEl) {
      const headerBtn = document.querySelector(
        '#auth-header-slot [data-open-auth]'
      );
      if (isElementVisibleForMorph(headerBtn)) {
        return headerBtn;
      }
    }
    return null;
  }

  function applyOriginMorphVars(originEl, rect) {
    if (!modalRoot || !originEl || !rect) {
      return;
    }
    const targetCX = window.innerWidth / 2;
    const targetCY = window.innerHeight / 2;
    const btnCX = rect.left + rect.width / 2;
    const btnCY = rect.top + rect.height / 2;
    const dx = Math.round(btnCX - targetCX);
    const dy = Math.round(btnCY - targetCY);
    const startW = Math.round(rect.width);
    const startH = Math.round(rect.height);
    const startR = Math.max(12, Math.round(startH / 2));
    const computedStyle = window.getComputedStyle(originEl);

    modalRoot.style.setProperty('--morph-dx', `${dx}px`);
    modalRoot.style.setProperty('--morph-dy', `${dy}px`);
    modalRoot.style.setProperty('--morph-start-w', `${startW}px`);
    modalRoot.style.setProperty('--morph-start-h', `${startH}px`);
    modalRoot.style.setProperty('--morph-start-r', `${startR}px`);
    modalRoot.style.setProperty(
      '--morph-start-font-size',
      computedStyle.fontSize || '0.84rem'
    );

    const isOriginDark = Boolean(originEl.closest('.site-header.is-over-dark'));
    modalRoot.classList.toggle('is-origin-dark', isOriginDark);

    if (authGhostLabelEl) {
      authGhostLabelEl.textContent = originEl.textContent.trim() || 'Войти';
    }
  }

  function clearOriginMorphVars() {
    if (!modalRoot) {
      return;
    }
    modalRoot.style.removeProperty('--morph-dx');
    modalRoot.style.removeProperty('--morph-dy');
    modalRoot.style.removeProperty('--morph-start-w');
    modalRoot.style.removeProperty('--morph-start-h');
    modalRoot.style.removeProperty('--morph-start-r');
    modalRoot.style.removeProperty('--morph-start-font-size');
  }

  function focusActiveTabInput() {
    if (!modalRoot || modalRoot.hidden || !authModalOpen) {
      return;
    }
    const targetInput =
      activeTab === 'login'
        ? modalRoot.querySelector('#auth-login-email')
        : modalRoot.querySelector('#auth-reg-name');
    if (targetInput && typeof targetInput.focus === 'function') {
      targetInput.focus({ preventScroll: true });
    }
  }

  function triggerModalHeightSync() {
    if (!modalRoot) {
      return;
    }
    modalRoot.classList.add('is-height-syncing');
    if (heightSyncTimer !== null) {
      clearTimeout(heightSyncTimer);
    }
    heightSyncTimer = setTimeout(() => {
      heightSyncTimer = null;
      if (modalRoot) {
        modalRoot.classList.remove('is-height-syncing');
      }
    }, 380);
  }

  function clearFormInvalidStates(scopeEl) {
    if (!scopeEl) {
      return;
    }
    scopeEl.querySelectorAll('.is-field-invalid').forEach((el) => {
      clearFieldInvalid(el);
    });
  }

  function showAuthAlert(slotEl, message) {
    if (!slotEl) {
      return;
    }
    const syncHeight = () => {
      if (authModalOpen && modalRoot && !modalRoot.hidden) {
        triggerModalHeightSync();
        syncAuthDialogSize();
      }
    };
    showLiquidAlert(slotEl, message, { onHeightChange: syncHeight });
  }

  function hideAuthAlert(slotEl, { syncSize = true } = {}) {
    if (!slotEl) {
      return;
    }
    const wasVisible = slotEl.classList.contains('is-visible');
    if (wasVisible && syncSize) {
      triggerModalHeightSync();
    }
    hideLiquidAlert(slotEl);
    if (syncSize && wasVisible && authModalOpen && modalRoot && !modalRoot.hidden) {
      syncAuthDialogSize();
    }
  }

  function createAuthModal() {
    if (modalRoot) {
      return modalRoot;
    }

    const modal = document.createElement('div');
    modal.id = 'auth-modal';
    modal.className = 'auth-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'auth-modal-title');
    modal.setAttribute('aria-hidden', 'true');
    modal.hidden = true;

    modal.innerHTML = `
      <div class="auth-modal-backdrop" data-close-auth></div>
      <div class="auth-morph-stage">
        <div class="auth-morph-x" id="auth-morph-x">
          <div class="auth-morph-y" id="auth-morph-y">
            <div class="auth-dialog" id="auth-dialog">
              <span class="auth-morph-ghost-label" id="auth-morph-ghost-label" aria-hidden="true">Войти</span>
              <div class="auth-modal-scroll" id="auth-modal-scroll">
                <div class="auth-modal-body" id="auth-modal-body">
                  <div class="auth-modal-header">
                    <h2 class="auth-modal-title" id="auth-modal-title">Аккаунт OUTLINE</h2>
                    <button type="button" class="auth-modal-close" data-close-auth aria-label="Закрыть">×</button>
                  </div>

                  <div class="auth-tabs" role="tablist" data-active-tab="login">
                    <span class="auth-tabs-thumb" aria-hidden="true"></span>
                    <button type="button" class="auth-tab is-active" role="tab" data-tab="login" aria-selected="true">Вход</button>
                    <button type="button" class="auth-tab" role="tab" data-tab="register" aria-selected="false">Регистрация</button>
                  </div>

                  <form id="auth-login-form" class="auth-form" novalidate>
                    ${renderLiquidAlertMarkup('auth-login-error', 'auth-login-error-slot')}
                    <div class="form-field">
                      <label class="form-label" for="auth-login-email">Email</label>
                      <input class="form-input" id="auth-login-email" type="email" autocomplete="email" required placeholder="name@example.com">
                    </div>
                    <div class="form-field">
                      <label class="form-label" for="auth-login-password">Пароль</label>
                      <input class="form-input" id="auth-login-password" type="password" autocomplete="current-password" required placeholder="Введите пароль">
                    </div>
                    <button type="submit" class="btn btn-primary btn-md auth-submit-btn">Войти</button>
                  </form>

                  <form id="auth-register-form" class="auth-form" hidden novalidate>
                    ${renderLiquidAlertMarkup('auth-register-error', 'auth-register-error-slot')}
                    <div class="form-field">
                      <label class="form-label" for="auth-reg-name">Имя и фамилия</label>
                      <input class="form-input" id="auth-reg-name" type="text" minlength="2" maxlength="80" autocomplete="name" required placeholder="Алексей Соколов">
                    </div>
                    <div class="form-field">
                      <label class="form-label" for="auth-reg-email">Email</label>
                      <input class="form-input" id="auth-reg-email" type="email" maxlength="120" autocomplete="email" required placeholder="name@example.com">
                    </div>
                    <div class="form-field">
                      <label class="form-label" for="auth-reg-phone">Телефон (необязательно)</label>
                      <input class="form-input" id="auth-reg-phone" type="tel" maxlength="20" autocomplete="tel" placeholder="+7 (999) 000-00-00">
                    </div>
                    <div class="form-field">
                      <label class="form-label" for="auth-reg-password">Пароль</label>
                      <input class="form-input" id="auth-reg-password" type="password" minlength="6" maxlength="100" autocomplete="new-password" required placeholder="Минимум 6 символов">
                      <span class="form-hint">Минимум 6 символов</span>
                    </div>
                    <button type="submit" class="btn btn-primary btn-md auth-submit-btn">Создать аккаунт</button>
                  </form>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modal);
    modalRoot = modal;
    authDialogEl = modal.querySelector('#auth-dialog');
    authScrollEl = modal.querySelector('#auth-modal-scroll');
    authBodyEl = modal.querySelector('#auth-modal-body');
    authGhostLabelEl = modal.querySelector('#auth-morph-ghost-label');

    const tabBtns = modal.querySelectorAll('.auth-tab');
    const loginForm = modal.querySelector('#auth-login-form');
    const registerForm = modal.querySelector('#auth-register-form');
    const loginAlertSlot = modal.querySelector('#auth-login-error-slot');
    const registerAlertSlot = modal.querySelector('#auth-register-error-slot');
    const loginEmailInput = modal.querySelector('#auth-login-email');
    const loginPasswordInput = modal.querySelector('#auth-login-password');
    const regNameInput = modal.querySelector('#auth-reg-name');
    const regEmailInput = modal.querySelector('#auth-reg-email');
    const regPhoneInput = modal.querySelector('#auth-reg-phone');
    const regPasswordInput = modal.querySelector('#auth-reg-password');

    const regPhoneMask = attachRuPhoneMask(regPhoneInput);

    modal.querySelectorAll('.auth-form .form-input').forEach((input) => {
      input.addEventListener('input', () => {
        const form = input.closest('.auth-form');
        const wasServerError = form && form.dataset.serverError === '1';
        if (wasServerError) {
          delete form.dataset.serverError;
          clearFormInvalidStates(form);
          const slot = form.querySelector('.liquid-alert-slot');
          if (slot && slot.classList.contains('is-visible')) {
            hideAuthAlert(slot);
          }
          return;
        }

        const wasInvalid = input.classList.contains('is-field-invalid');
        clearFieldInvalid(input);
        if (!wasInvalid || !form) {
          return;
        }
        if (!form.querySelector('.is-field-invalid')) {
          const slot = form.querySelector('.liquid-alert-slot');
          if (slot && slot.classList.contains('is-visible')) {
            hideAuthAlert(slot);
          }
        }
      });
    });

    modal.addEventListener('click', (e) => {
      if (e.target.closest('[data-close-auth]')) {
        closeAuthModal({ reason: 'cancel' });
      }
    });

    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.dataset.tab === 'register' ? 'register' : 'login';
        if (nextTab === activeTab) {
          return;
        }
        switchAuthTab(nextTab, { focusInput: true, animatePanel: true });
      });
    });

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      delete loginForm.dataset.serverError;
      clearFormInvalidStates(loginForm);

      const emailVal = loginEmailInput.value.trim();
      const passwordVal = loginPasswordInput.value;

      if (!emailVal && !passwordVal) {
        markFieldInvalid(loginEmailInput, { focus: true });
        markFieldInvalid(loginPasswordInput, { focus: false });
        showAuthAlert(loginAlertSlot, 'Введите email и пароль.');
        return;
      }

      const emailCheck = validateEmail(emailVal);
      if (!emailCheck.ok) {
        markFieldInvalid(loginEmailInput, { focus: true });
        showAuthAlert(loginAlertSlot, emailCheck.error);
        return;
      }

      if (!passwordVal) {
        markFieldInvalid(loginPasswordInput, { focus: true });
        showAuthAlert(loginAlertSlot, 'Введите пароль.');
        return;
      }

      hideAuthAlert(loginAlertSlot);

      const submitBtn = loginForm.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Вход...';

      try {
        const data = await window.OutlineAPI.login({
          email: emailCheck.normalized,
          password: passwordVal,
        });
        window.OutlineAPI.setAuth(data.token, data.user);
        closeAuthModal({ reason: 'success' });
        loginForm.reset();
        clearFormInvalidStates(loginForm);
        hideAuthAlert(loginAlertSlot, { syncSize: false });
        renderAuthSlot({ animateUserPill: true });
        showToast(`С возвращением, ${data.user.FullName}`, 'success');
        window.dispatchEvent(
          new CustomEvent('outline:auth-changed', {
            detail: { user: data.user, slotAlreadyRendered: true },
          })
        );
      } catch (err) {
        loginForm.dataset.serverError = '1';
        markFieldInvalid(loginEmailInput, { focus: true });
        markFieldInvalid(loginPasswordInput, { focus: false });
        showAuthAlert(
          loginAlertSlot,
          err.message || 'Неверный email или пароль.'
        );
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Войти';
      }
    });

    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      delete registerForm.dataset.serverError;
      clearFormInvalidStates(registerForm);

      const nameVal = regNameInput.value.trim();
      const emailVal = regEmailInput.value.trim();
      const phoneVal = regPhoneInput.value.trim();
      const passwordVal = regPasswordInput.value;

      const nameCheck = validateFullName(regNameInput.value);
      const emailCheck = validateEmail(regEmailInput.value);
      const phoneCheck = validateRuPhone(regPhoneInput.value, { required: false });
      const passwordCheck = validatePassword(regPasswordInput.value);

      const invalidTargets = [];
      let firstError = '';

      if (!nameCheck.ok) {
        invalidTargets.push(regNameInput);
        if (!firstError) {
          firstError = nameCheck.error;
        }
      }
      if (!emailCheck.ok) {
        invalidTargets.push(regEmailInput);
        if (!firstError) {
          firstError = emailCheck.error;
        }
      }
      if (!phoneCheck.ok) {
        invalidTargets.push(regPhoneInput);
        if (!firstError) {
          firstError = phoneCheck.error;
        }
      }
      if (!passwordCheck.ok) {
        invalidTargets.push(regPasswordInput);
        if (!firstError) {
          firstError = passwordCheck.error;
        }
      }

      if (invalidTargets.length > 0) {
        invalidTargets.forEach((el, idx) =>
          markFieldInvalid(el, { focus: idx === 0 })
        );
        const alertText =
          !nameVal && !emailVal && !phoneVal && !passwordVal
            ? 'Заполните имя, email и пароль для создания аккаунта.'
            : firstError;
        showAuthAlert(registerAlertSlot, alertText);
        return;
      }

      hideAuthAlert(registerAlertSlot);

      const submitBtn = registerForm.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Создание...';

      try {
        const data = await window.OutlineAPI.register({
          fullName: nameCheck.normalized,
          email: emailCheck.normalized,
          phone: phoneCheck.normalized,
          password: regPasswordInput.value,
        });
        window.OutlineAPI.setAuth(data.token, data.user);
        closeAuthModal({ reason: 'success' });
        registerForm.reset();
        regPhoneMask.sync();
        clearFormInvalidStates(registerForm);
        hideAuthAlert(registerAlertSlot, { syncSize: false });
        renderAuthSlot({ animateUserPill: true });
        showToast(
          `Аккаунт создан. Добро пожаловать, ${data.user.FullName}!`,
          'success'
        );
        window.dispatchEvent(
          new CustomEvent('outline:auth-changed', {
            detail: { user: data.user, slotAlreadyRendered: true },
          })
        );
      } catch (err) {
        const details = (err && err.details) || {};
        if (details.fullName) {
          markFieldInvalid(regNameInput, { focus: true });
        } else if (details.email) {
          markFieldInvalid(regEmailInput, { focus: true });
        } else if (details.phone) {
          markFieldInvalid(regPhoneInput, { focus: true });
        } else if (details.password) {
          markFieldInvalid(regPasswordInput, { focus: true });
        }
        showAuthAlert(
          registerAlertSlot,
          err.message || 'Не удалось создать аккаунт.'
        );
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Создать аккаунт';
      }
    });

    return modal;
  }

  function switchAuthTab(tab, options = {}) {
    if (!modalRoot) {
      return;
    }
    const { focusInput = true, animatePanel = false } = options;
    activeTab = tab === 'register' ? 'register' : 'login';

    clearTabChoreographyTimers();

    const tabsContainer = modalRoot.querySelector('.auth-tabs');
    const tabBtns = modalRoot.querySelectorAll('.auth-tab');
    const loginForm = modalRoot.querySelector('#auth-login-form');
    const registerForm = modalRoot.querySelector('#auth-register-form');
    const loginAlertSlot = modalRoot.querySelector('#auth-login-error-slot');
    const registerAlertSlot = modalRoot.querySelector('#auth-register-error-slot');

    if (tabsContainer) {
      tabsContainer.dataset.activeTab = activeTab;
    }

    hideAuthAlert(loginAlertSlot, { syncSize: false });
    hideAuthAlert(registerAlertSlot, { syncSize: false });
    delete loginForm.dataset.serverError;
    delete registerForm.dataset.serverError;
    clearFormInvalidStates(loginForm);
    clearFormInvalidStates(registerForm);

    tabBtns.forEach((btn) => {
      const isSelected = btn.dataset.tab === activeTab;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-selected', String(isSelected));
    });

    loginForm.classList.remove('is-panel-entering');
    registerForm.classList.remove('is-panel-entering');

    loginForm.hidden = activeTab !== 'login';
    registerForm.hidden = activeTab !== 'register';

    if (authScrollEl) {
      authScrollEl.scrollTop = 0;
    }

    const activeForm = activeTab === 'login' ? loginForm : registerForm;

    if (animatePanel && !prefersReducedMotion()) {
      void activeForm.offsetWidth;
      activeForm.classList.add('is-panel-entering');

      const onAnimationEnd = (e) => {
        if (e.target === activeForm) {
          cleanup();
        }
      };

      const cleanup = () => {
        activeForm.removeEventListener('animationend', onAnimationEnd);
        activeForm.classList.remove('is-panel-entering');
        if (tabAnimationCleanup === cleanup) {
          tabAnimationCleanup = null;
        }
      };

      tabAnimationCleanup = cleanup;
      activeForm.addEventListener('animationend', onAnimationEnd);
      tabPanelTimer = setTimeout(() => {
        tabPanelTimer = null;
        cleanup();
      }, 380);
    }

    if (authModalOpen && !modalRoot.hidden) {
      syncAuthDialogSize();
    }

    if (focusInput && authModalOpen) {
      const focusDelay = animatePanel ? 160 : 60;
      tabFocusTimer = setTimeout(() => {
        tabFocusTimer = null;
        focusActiveTabInput();
      }, focusDelay);
    }
  }

  function closeMobileNav() {
    const nav = document.getElementById('main-nav');
    const burger = document.getElementById('burger-btn');
    if (nav && burger) {
      nav.classList.remove('is-open');
      burger.setAttribute('aria-expanded', 'false');
    }
  }

  function openAuthModal(tab = 'login', triggerEl = null) {
    const token = ++authAnimToken;
    clearAuthTimers();
    disconnectBodyResizeObserver();
    authModalOpen = true;

    window.dispatchEvent(new CustomEvent('outline:auth-modal-opened'));
    const modal = createAuthModal();
    closeMobileNav();

    previousFocusedEl = document.activeElement;
    const reduced = prefersReducedMotion();
    const originEl = reduced ? null : resolveOriginButton(triggerEl);
    const originRect = originEl ? originEl.getBoundingClientRect() : null;

    lockScrollWithCompensation();
    switchAuthTab(tab, { focusInput: false, animatePanel: false });

    const canReverseMidFlight = Boolean(
      !modal.hidden &&
        !modal.classList.contains('is-success-closing') &&
        !modal.classList.contains('is-centered-fallback') &&
        originEl &&
        originEl === activeOriginEl
    );

    if (canReverseMidFlight) {
      clearAllMorphHidden(originEl);
      originEl.classList.add('is-auth-morph-hidden');
      modal.classList.remove('is-settled', 'is-success-closing', 'is-measuring');
      syncAuthDialogSize();
    } else {
      clearAllMorphHidden();
      modal.classList.remove(
        'is-open',
        'is-settled',
        'is-success-closing',
        'is-centered-fallback',
        'is-origin-dark'
      );
      modal.classList.add('is-measuring');
      modal.hidden = false;
      modal.setAttribute('aria-hidden', 'false');

      const { targetW, maxH } = getAuthModalBounds();
      modal.style.setProperty('--morph-target-w', `${targetW}px`);
      const targetH = measureAuthTargetHeight(maxH);
      modal.style.setProperty('--morph-target-h', `${targetH}px`);

      if (originEl && originRect && originRect.width > 0 && originRect.height > 0) {
        applyOriginMorphVars(originEl, originRect);
        originEl.classList.add('is-auth-morph-hidden');
        activeOriginEl = originEl;
      } else {
        activeOriginEl = null;
        clearOriginMorphVars();
        modal.classList.add('is-centered-fallback');
      }

      void authDialogEl.offsetHeight;
      modal.classList.remove('is-measuring');
      void authDialogEl.offsetHeight;
    }

    modal.setAttribute('aria-hidden', 'false');

    authRafId = requestAnimationFrame(() => {
      authRafId = null;
      if (token !== authAnimToken || !authModalOpen) {
        return;
      }
      modal.classList.add('is-open');
    });

    const settleDelay = reduced ? 140 : 510;
    addAuthTimer(() => {
      if (token !== authAnimToken || !authModalOpen || modal.hidden) {
        return;
      }
      modal.classList.add('is-settled');
      syncAuthDialogSize();
      connectBodyResizeObserver(token);
    }, settleDelay);

    const focusDelay = reduced ? 80 : 260;
    addAuthTimer(() => {
      if (token !== authAnimToken || !authModalOpen) {
        return;
      }
      focusActiveTabInput();
    }, focusDelay);
  }

  function closeAuthModal({ reason = 'cancel' } = {}) {
    if (!modalRoot || modalRoot.hidden) {
      clearAllMorphHidden();
      unlockScrollCompensation();
      authModalOpen = false;
      return;
    }

    if (!authModalOpen && reason !== 'success') {
      return;
    }

    const token = ++authAnimToken;
    const reduced = prefersReducedMotion();
    authModalOpen = false;
    clearAuthTimers();
    disconnectBodyResizeObserver();
    modalRoot.classList.remove('is-settled', 'is-measuring', 'is-height-syncing');

    if (
      modalRoot.contains(document.activeElement) &&
      typeof document.activeElement.blur === 'function'
    ) {
      document.activeElement.blur();
    }

    if (reason === 'success') {
      clearAllMorphHidden();
      activeOriginEl = null;
      previousFocusedEl = null;
      modalRoot.classList.remove('is-centered-fallback', 'is-origin-dark');
      modalRoot.classList.add('is-success-closing');
      modalRoot.classList.remove('is-open');

      const delay = reduced ? 130 : 280;
      addAuthTimer(() => {
        if (token !== authAnimToken) {
          return;
        }
        modalRoot.hidden = true;
        modalRoot.setAttribute('aria-hidden', 'true');
        modalRoot.classList.remove('is-success-closing');
        modalRoot
          .querySelectorAll('.auth-form.is-panel-entering')
          .forEach((form) => form.classList.remove('is-panel-entering'));
        unlockScrollCompensation();
      }, delay);
      return;
    }

    if (!reduced && activeOriginEl && isElementVisibleForMorph(activeOriginEl)) {
      const originRect = activeOriginEl.getBoundingClientRect();
      applyOriginMorphVars(activeOriginEl, originRect);
      modalRoot.classList.remove('is-centered-fallback', 'is-success-closing');
    } else {
      clearAllMorphHidden();
      clearOriginMorphVars();
      modalRoot.classList.remove('is-origin-dark', 'is-success-closing');
      modalRoot.classList.add('is-centered-fallback');
    }

    modalRoot.classList.remove('is-open');

    const closeDelay = reduced
      ? 140
      : modalRoot.classList.contains('is-centered-fallback')
        ? 280
        : 410;
    const originToFocus = activeOriginEl;
    const fallbackFocus = previousFocusedEl;

    addAuthTimer(() => {
      if (token !== authAnimToken) {
        return;
      }

      const restoreTarget =
        originToFocus && isElementVisibleForMorph(originToFocus)
          ? originToFocus
          : fallbackFocus && fallbackFocus.isConnected
            ? fallbackFocus
            : null;

      clearAllMorphHidden();
      modalRoot.hidden = true;
      modalRoot.setAttribute('aria-hidden', 'true');
      modalRoot.classList.remove(
        'is-centered-fallback',
        'is-origin-dark',
        'is-success-closing'
      );
      modalRoot
        .querySelectorAll('.auth-form.is-panel-entering')
        .forEach((form) => form.classList.remove('is-panel-entering'));
      unlockScrollCompensation();

      activeOriginEl = null;
      previousFocusedEl = null;

      if (restoreTarget && typeof restoreTarget.focus === 'function') {
        restoreTarget.focus({ preventScroll: true });
      }
    }, closeDelay);
  }

  function setupMobileNav() {
    const burger = document.getElementById('burger-btn');
    const nav = document.getElementById('main-nav');
    if (!burger || !nav) {
      return;
    }

    burger.addEventListener('click', () => {
      const isOpen = nav.classList.toggle('is-open');
      burger.setAttribute('aria-expanded', String(isOpen));
    });

    nav.querySelectorAll('.nav-link').forEach((link) => {
      link.addEventListener('click', closeMobileNav);
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth > 768) {
        closeMobileNav();
      }
    });
  }

  function attachImageFallbacks(root = document) {
    const scope = root && root.querySelectorAll ? root : document;
    const images = scope.querySelectorAll('.has-fallback > img');

    images.forEach((img) => {
      const container = img.closest('.has-fallback');
      if (!container) {
        return;
      }

      if (img.dataset.fallbackBound === '1') {
        if (img.complete) {
          if (img.naturalWidth > 0) {
            container.classList.add('is-loaded');
          } else {
            container.classList.remove('is-loaded');
            container.classList.add('is-fallback');
          }
        }
        return;
      }
      img.dataset.fallbackBound = '1';

      const markLoaded = () => {
        container.classList.add('is-loaded');
        container.classList.remove('is-fallback');
      };

      const markFallback = () => {
        container.classList.remove('is-loaded');
        container.classList.add('is-fallback');
      };

      img.addEventListener('error', markFallback);
      img.addEventListener('load', () => {
        if (img.naturalWidth > 0) {
          markLoaded();
        } else {
          markFallback();
        }
      });

      if (img.complete) {
        if (img.naturalWidth > 0) {
          markLoaded();
        } else {
          markFallback();
        }
      }
    });
  }

  async function syncSession() {
    if (!window.OutlineAPI || !window.OutlineAPI.getToken()) {
      return;
    }
    try {
      const data = await window.OutlineAPI.getMe();
      if (data && data.user) {
        window.OutlineAPI.setAuth(window.OutlineAPI.getToken(), data.user);
        renderAuthSlot();
      }
    } catch (err) {
      // При 401 OutlineAPI сам очистит сессию и отправит outline:auth-changed
    }
  }

  document.addEventListener('click', (e) => {
    const openTrigger = e.target.closest('[data-open-auth]');
    if (openTrigger) {
      openAuthModal(openTrigger.dataset.openAuth || 'login', openTrigger);
      return;
    }

    const logoutTrigger = e.target.closest('[data-action="logout"]');
    if (logoutTrigger) {
      if (window.OutlineAPI) {
        window.OutlineAPI.clearAuth();
      }
      closeMobileNav();
      renderAuthSlot();
      showToast('Вы вышли из аккаунта.', 'info');
      window.dispatchEvent(
        new CustomEvent('outline:auth-changed', {
          detail: { user: null, slotAlreadyRendered: true },
        })
      );
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (authModalOpen || (modalRoot && modalRoot.classList.contains('is-open'))) {
        closeAuthModal({ reason: 'cancel' });
      } else {
        closeMobileNav();
      }
    }
  });

  window.addEventListener('wheel', handleAuthModalWheel, { passive: false });
  window.addEventListener('touchmove', handleAuthModalTouchMove, {
    passive: false,
  });

  window.addEventListener('outline:auth-changed', (e) => {
    if (e.detail && e.detail.slotAlreadyRendered) {
      return;
    }
    renderAuthSlot();
  });

  document.addEventListener('DOMContentLoaded', () => {
    highlightActiveNav();
    initHeaderScrollState();
    initAdaptiveHeaderGlass();
    setupMobileNav();
    createAuthModal();
    renderAuthSlot();
    attachImageFallbacks(document);
    syncSession();
  });

  window.OutlineUI = {
    openAuthModal,
    closeAuthModal,
    showToast,
    renderAuthSlot,
    attachImageFallbacks,
    extractPhoneDigits,
    formatRuPhoneValue,
    attachRuPhoneMask,
    validateRuPhone,
    validateEmail,
    validateFullName,
    validatePassword,
    markFieldInvalid,
    clearFieldInvalid,
    renderLiquidAlertMarkup,
    showLiquidAlert,
    hideLiquidAlert,
  };
})();
