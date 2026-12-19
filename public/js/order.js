'use strict';

(() => {
  const ALLOWED_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'One Size'];
  const CLOTHING_SIZES = ['XS', 'S', 'M', 'L', 'XL'];
  const PREP_TEXT_CLOTHING = 'Отпарим вещь к визиту · Оплата только после примерки';
  const PREP_TEXT_ACCESSORY = 'Проверим и подготовим к визиту · Оплата после осмотра';
  const ALLOWED_PAYMENT_METHODS = [
    'Картой при получении',
    'Наличными при получении',
  ];
  const VISIT_SLOTS = ['10:00', '11:30', '13:00', '15:00', '17:00', '19:00', '20:30'];
  const SHORT_WEEKDAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  const SHORT_MONTHS = [
    'янв', 'фев', 'мар', 'апр', 'май', 'июн',
    'июл', 'авг', 'сен', 'окт', 'ноя', 'дек',
  ];

  let availableProducts = [];
  let availableDates = [];
  let selectedDateKey = '';
  let selectedTime = '15:00';
  let loadController = null;
  let pickerState = 'CLOSED'; // 'CLOSED' | 'OPENING' | 'OPEN' | 'COMMITTING' | 'CLOSING'
  let pickerFocusTimer = null;
  let pickerCommitTimer = null;
  let pendingSummarySwap = null;
  const pickerSpring = {
    rafId: null,
    lastTime: 0,
    openElapsed: 0,
    closeElapsed: 0,
    w: 0,
    vw: 0,
    targetW: 0,
    h: 50,
    vh: 0,
    targetH: 50,
    wClosed: 0,
    hClosed: 50,
    wOpen: 0,
    hOpen: 360,
    wPeak: 0,
    peakPerSide: 25,
    settledPerSide: 11,
    extraScale: 1,
    closedBgAlpha: 1,
    bubbleAlpha: 0,
    solidAlpha: 0,
    itemsRevealed: false,
    revealedTriggerOnClose: true,
    summaryBeatFired: true,
  };
  let displayedTotal = null;
  let priceAnimRaf = null;
  let orderPhoneMask = null;
  let isOrderServerError = false;
  let lastOrderErrorFields = [];
  let lastOrderAlertKind = null;

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatPrice(price) {
    return `${new Intl.NumberFormat('ru-RU').format(Math.round(Number(price) || 0))} ₽`;
  }

  function formatRussianDateTime(value) {
    if (!value) {
      return '—';
    }
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      return '—';
    }
    return new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
      .format(date)
      .replace(/\s*г\.,\s*/g, ', ')
      .replace(/\.(\s)/g, '$1');
  }

  function pad2(num) {
    return String(num).padStart(2, '0');
  }

  function toDateKey(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function getToneKey(product) {
    if (!product) {
      return 'base';
    }
    if (product.CategoryID === 1 || product.CategoryName === 'Верхняя одежда') {
      return 'outerwear';
    }
    if (product.CategoryID === 3 || product.CategoryName === 'Аксессуары') {
      return 'accessories';
    }
    return 'base';
  }

  function isAccessoryProduct(product) {
    if (!product) {
      return false;
    }
    return (
      product.Category === 'Аксессуары' ||
      product.CategoryName === 'Аксессуары' ||
      product.CategoryID === 3
    );
  }

  function getSelectedProduct() {
    const hiddenInput = document.getElementById('order-product');
    if (!hiddenInput || !hiddenInput.value) {
      return null;
    }
    const id = Number(hiddenInput.value);
    return availableProducts.find((item) => item.ProductID === id) || null;
  }

  function getSelectedRadioValue(name, fallback) {
    const checked = document.querySelector(`input[name="${name}"]:checked`);
    return checked ? checked.value : fallback;
  }

  function setRadioValue(name, value) {
    const radio = document.querySelector(
      `input[name="${name}"][value="${CSS.escape(value)}"]`
    );
    if (radio) {
      radio.checked = true;
    }
  }

  function syncPaymentCardSelection() {
    document.querySelectorAll('.order-payment-card').forEach((card) => {
      const radio = card.querySelector('input[type="radio"]');
      card.classList.toggle('is-selected', Boolean(radio && radio.checked));
    });
  }

  function syncSizePillSelection() {
    const group = document.getElementById('order-size-group');
    if (!group) {
      return;
    }
    group.querySelectorAll('.order-size-pill, label').forEach((pill) => {
      const radio = pill.querySelector('input[type="radio"]');
      pill.classList.toggle(
        'is-selected',
        Boolean(radio && radio.checked && !radio.disabled)
      );
    });
  }

  /* ========================================================================
     Тактильная физика контролов (95ms утапливание, оптическое кольцо, кивок)
     ======================================================================== */
  const TACTILE_SELECTOR =
    '#order-size-group label, .order-date-chip, .order-time-chip, .order-qty-btn, .order-payment-card';
  const pressTimers = new WeakMap();
  const pressStartTimes = new WeakMap();
  const tapTimers = new WeakMap();
  let qtyBumpTimer = null;

  function clearTactileTimers(el) {
    if (!el) {
      return;
    }
    const pTimer = pressTimers.get(el);
    if (pTimer) {
      clearTimeout(pTimer);
      pressTimers.delete(el);
    }
    const tTimer = tapTimers.get(el);
    if (tTimer) {
      clearTimeout(tTimer);
      tapTimers.delete(el);
    }
  }

  function isControlDisabled(el) {
    if (!el) return true;
    if (
      el.disabled ||
      el.getAttribute('aria-disabled') === 'true' ||
      el.classList.contains('is-unavailable')
    ) {
      return true;
    }
    const nestedInput = el.querySelector && el.querySelector('input');
    return Boolean(nestedInput && nestedInput.disabled);
  }

  function startTactilePress(el) {
    if (isControlDisabled(el)) return;
    const prevTimer = pressTimers.get(el);
    if (prevTimer) {
      clearTimeout(prevTimer);
      pressTimers.delete(el);
    }
    pressStartTimes.set(el, performance.now());
    el.classList.add('is-pressed');
  }

  function releaseTactilePress(el) {
    if (!el || !el.classList.contains('is-pressed')) return;
    const started = pressStartTimes.get(el) || 0;
    const elapsed = performance.now() - started;
    const remaining = Math.max(0, 95 - elapsed);

    const prevTimer = pressTimers.get(el);
    if (prevTimer) {
      clearTimeout(prevTimer);
    }

    if (remaining <= 4) {
      el.classList.remove('is-pressed');
      pressTimers.delete(el);
      return;
    }

    const timerId = setTimeout(() => {
      el.classList.remove('is-pressed');
      pressTimers.delete(el);
    }, remaining);
    pressTimers.set(el, timerId);
  }

  function triggerTapHalo(el) {
    if (isControlDisabled(el)) return;
    const prefersReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    if (prefersReducedMotion) return;

    const prevTimer = tapTimers.get(el);
    if (prevTimer) {
      clearTimeout(prevTimer);
      tapTimers.delete(el);
    }

    if (el.classList.contains('is-tapped')) {
      el.classList.remove('is-tapped');
      void el.offsetWidth;
    }

    el.classList.add('is-tapped');
    const timerId = setTimeout(() => {
      el.classList.remove('is-tapped');
      tapTimers.delete(el);
    }, 460);
    tapTimers.set(el, timerId);
  }

  function triggerQuantityBump() {
    const input = document.getElementById('order-quantity');
    if (!input) {
      return;
    }
    const prefersReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    if (prefersReducedMotion) {
      return;
    }

    clearTimeout(qtyBumpTimer);
    input.classList.remove('is-bumped');
    void input.offsetWidth;
    input.classList.add('is-bumped');
    qtyBumpTimer = setTimeout(() => {
      input.classList.remove('is-bumped');
      qtyBumpTimer = null;
    }, 220);
  }

  function initTactileControls() {
    let activePressedEl = null;

    document.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') {
        return;
      }
      const el = e.target.closest(TACTILE_SELECTOR);
      if (!el || isControlDisabled(el)) {
        return;
      }
      if (activePressedEl && activePressedEl !== el) {
        releaseTactilePress(activePressedEl);
      }
      activePressedEl = el;
      startTactilePress(el);
    });

    const releaseActive = () => {
      if (activePressedEl) {
        releaseTactilePress(activePressedEl);
        activePressedEl = null;
      }
    };

    window.addEventListener('pointerup', releaseActive);
    window.addEventListener('pointercancel', releaseActive);

    document.addEventListener('pointerout', (e) => {
      if (
        activePressedEl &&
        e.target === activePressedEl &&
        !activePressedEl.contains(e.relatedTarget)
      ) {
        releaseTactilePress(activePressedEl);
        activePressedEl = null;
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.repeat || (e.key !== 'Enter' && e.key !== ' ')) {
        return;
      }
      const btn = e.target.closest(
        '.order-date-chip, .order-time-chip, .order-qty-btn'
      );
      if (!btn || isControlDisabled(btn)) {
        return;
      }
      startTactilePress(btn);
      releaseTactilePress(btn);
    });
  }

  function getQuantityValue() {
    const input = document.getElementById('order-quantity');
    if (!input) {
      return 1;
    }
    return Number(input.value);
  }

  function updateQuantityButtons() {
    const qty = getQuantityValue();
    const minusBtn = document.getElementById('qty-minus');
    const plusBtn = document.getElementById('qty-plus');
    if (minusBtn) {
      minusBtn.disabled = !Number.isFinite(qty) || qty <= 1;
    }
    if (plusBtn) {
      plusBtn.disabled = Number.isFinite(qty) && qty >= 10;
    }
  }

  function applySmartSizeRule(product, preferredSize = null) {
    const group = document.getElementById('order-size-group');
    const hint = document.getElementById('order-size-hint');
    const prepTextEl = document.getElementById('summary-prep-text');
    if (!group) {
      return;
    }

    const pills = Array.from(group.querySelectorAll('.order-size-pill'));
    const hasProduct = Boolean(product);
    const accessory = isAccessoryProduct(product);

    pills.forEach((pill) => {
      const radio = pill.querySelector('input[type="radio"][name="size"]');
      if (!radio) {
        return;
      }
      const val = radio.value;
      let allowed = true;
      if (hasProduct) {
        allowed = accessory ? val === 'One Size' : val !== 'One Size';
      }

      radio.disabled = !allowed;
      pill.classList.toggle('is-unavailable', !allowed);
      pill.setAttribute('aria-disabled', allowed ? 'false' : 'true');

      if (!allowed) {
        clearTactileTimers(pill);
        pill.classList.remove('is-pressed', 'is-tapped');
      }
    });

    const currentChecked = group.querySelector('input[name="size"]:checked');
    const currentVal = currentChecked ? currentChecked.value : null;

    let targetSize = null;
    if (accessory) {
      targetSize = 'One Size';
    } else if (hasProduct) {
      if (preferredSize && CLOTHING_SIZES.includes(preferredSize)) {
        targetSize = preferredSize;
      } else if (currentVal && CLOTHING_SIZES.includes(currentVal)) {
        targetSize = currentVal;
      } else {
        targetSize = 'M';
      }
    } else if (
      preferredSize &&
      (CLOTHING_SIZES.includes(preferredSize) || preferredSize === 'One Size')
    ) {
      targetSize = preferredSize;
    } else if (currentVal && ALLOWED_SIZES.includes(currentVal)) {
      targetSize = currentVal;
    } else {
      targetSize = 'M';
    }

    const targetRadio = group.querySelector(
      `input[name="size"][value="${CSS.escape(targetSize)}"]`
    );
    if (targetRadio && !targetRadio.disabled) {
      targetRadio.checked = true;
    }

    clearFieldError('size');

    if (hint) {
      if (accessory) {
        hint.textContent = 'Для аксессуаров подходит универсальный размер One Size.';
        hint.hidden = false;
      } else {
        hint.textContent = '';
        hint.hidden = true;
      }
    }

    if (prepTextEl) {
      prepTextEl.textContent = accessory ? PREP_TEXT_ACCESSORY : PREP_TEXT_CLOTHING;
    }

    syncSizePillSelection();
  }

  /* ========================================================================
     Тактильные чипы даты + сетка слотов времени
     ======================================================================== */
  function buildSlotDate(dateObj, timeStr) {
    const [hStr, mStr] = String(timeStr).split(':');
    return new Date(
      dateObj.getFullYear(),
      dateObj.getMonth(),
      dateObj.getDate(),
      Number(hStr),
      Number(mStr),
      0,
      0
    );
  }

  function isSlotAvailableForDate(dateItem, timeStr) {
    if (!dateItem) {
      return false;
    }
    if (!dateItem.isToday) {
      return true;
    }
    const slotDate = buildSlotDate(dateItem.date, timeStr);
    return slotDate.getTime() >= Date.now() + 30 * 60 * 1000;
  }

  function buildAvailableDates() {
    const now = new Date();
    const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayItem = { date: todayDate, isToday: true };
    const hasTodaySlots = VISIT_SLOTS.some((slot) =>
      isSlotAvailableForDate(todayItem, slot)
    );

    const startOffset = hasTodaySlots ? 0 : 1;
    const result = [];

    for (let i = 0; i < 7; i += 1) {
      const offset = startOffset + i;
      const d = new Date(todayDate);
      d.setDate(todayDate.getDate() + offset);

      let dayLabel = SHORT_WEEKDAYS[d.getDay()];
      if (offset === 0) {
        dayLabel = 'Сегодня';
      } else if (offset === 1) {
        dayLabel = 'Завтра';
      }

      result.push({
        key: toDateKey(d),
        offset,
        isToday: offset === 0,
        date: d,
        dayLabel,
        dateLabel: `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`,
      });
    }

    return result;
  }

  function syncHiddenOrderDate() {
    const hiddenDateInput = document.getElementById('order-date');
    const selectedDay = availableDates.find((d) => d.key === selectedDateKey);
    if (!hiddenDateInput) {
      return;
    }

    if (!selectedDay || !selectedTime) {
      hiddenDateInput.value = '';
      return;
    }

    const assembled = buildSlotDate(selectedDay.date, selectedTime);
    hiddenDateInput.value = assembled.toISOString();
  }

  function syncDateChipsUI() {
    const container = document.getElementById('order-date-chips');
    if (!container) {
      return;
    }
    container.querySelectorAll('.order-date-chip').forEach((btn) => {
      const isSelected = btn.dataset.dateKey === selectedDateKey;
      btn.classList.toggle('is-selected', isSelected);
      btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
    });
  }

  function renderDateChips() {
    const container = document.getElementById('order-date-chips');
    if (!container) {
      return;
    }
    const existing = Array.from(container.querySelectorAll('.order-date-chip'));
    const sameKeys =
      existing.length === availableDates.length &&
      existing.every((btn, idx) => btn.dataset.dateKey === availableDates[idx].key);

    if (sameKeys) {
      syncDateChipsUI();
      return;
    }

    existing.forEach(clearTactileTimers);

    container.innerHTML = availableDates
      .map((item) => {
        const isSelected = item.key === selectedDateKey;
        return `
          <button
            type="button"
            class="order-date-chip${isSelected ? ' is-selected' : ''}"
            role="radio"
            aria-checked="${isSelected ? 'true' : 'false'}"
            data-date-key="${escapeHtml(item.key)}"
          >
            <span class="order-date-day">${escapeHtml(item.dayLabel)}</span>
            <span class="order-date-num">${escapeHtml(item.dateLabel)}</span>
          </button>
        `;
      })
      .join('');
  }

  function syncTimeSlotsUI() {
    const container = document.getElementById('order-time-slots');
    if (!container) {
      return;
    }

    const currentDay = availableDates.find((d) => d.key === selectedDateKey);
    const validSlots = VISIT_SLOTS.filter((slot) =>
      isSlotAvailableForDate(currentDay, slot)
    );

    if (!validSlots.includes(selectedTime)) {
      selectedTime = validSlots[0] || VISIT_SLOTS[0];
    }

    container.querySelectorAll('.order-time-chip').forEach((btn) => {
      const slot = btn.dataset.time;
      const allowed = isSlotAvailableForDate(currentDay, slot);
      const isSelected = allowed && slot === selectedTime;
      btn.disabled = !allowed;
      btn.classList.toggle('is-unavailable', !allowed);
      btn.classList.toggle('is-selected', isSelected);
      btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
      if (!allowed) {
        clearTactileTimers(btn);
        btn.classList.remove('is-pressed', 'is-tapped');
      }
    });
  }

  function renderTimeSlots() {
    const container = document.getElementById('order-time-slots');
    if (!container) {
      return;
    }
    const existing = Array.from(container.querySelectorAll('.order-time-chip'));
    const sameSlots =
      existing.length === VISIT_SLOTS.length &&
      existing.every((btn, idx) => btn.dataset.time === VISIT_SLOTS[idx]);

    if (sameSlots) {
      syncTimeSlotsUI();
      return;
    }

    existing.forEach(clearTactileTimers);

    container.innerHTML = VISIT_SLOTS.map(
      (slot, index) => `
        <button
          type="button"
          class="order-time-chip"
          role="radio"
          aria-checked="false"
          data-time="${escapeHtml(slot)}"
          style="--slot-index: ${index}"
        ><span class="order-time-label">${escapeHtml(slot)}</span></button>
      `
    ).join('');

    syncTimeSlotsUI();
  }

  function initVisitSchedule() {
    availableDates = buildAvailableDates();
    const tomorrow = availableDates.find((d) => d.offset === 1);
    selectedDateKey = tomorrow
      ? tomorrow.key
      : (availableDates[0] && availableDates[0].key) || '';
    selectedTime = '15:00';

    renderDateChips();
    renderTimeSlots();
    syncHiddenOrderDate();
  }

  /* ========================================================================
     Кастомный выпадающий пикер модели (#product-picker)
     ======================================================================== */
  function isReducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function getPickerElements() {
    return {
      picker: document.getElementById('product-picker'),
      slot: document.getElementById('product-picker-slot'),
      shell: document.getElementById('product-picker-shell'),
      trigger: document.getElementById('product-picker-trigger'),
      listWrap: document.getElementById('product-picker-menu'),
      listInner: document.getElementById('product-picker-list-inner'),
      list: document.getElementById('product-picker-list'),
    };
  }

  function renderPickerTrigger(product) {
    const valueEl = document.querySelector('#product-picker-trigger .order-picker-value');
    if (!valueEl) {
      return;
    }

    if (!product) {
      valueEl.className = 'order-picker-value is-placeholder';
      valueEl.textContent = 'Выберите доступную модель...';
      return;
    }

    const tone = getToneKey(product);
    const safeTitle = escapeHtml(product.Title);
    const safeCategory = escapeHtml(product.CategoryName || '');
    const safeImage = escapeHtml(product.ImageURL || '');

    valueEl.className = 'order-picker-value';
    valueEl.innerHTML = `
      <span class="order-picker-selected-left">
        <span class="order-picker-trigger-thumb has-fallback">
          <img src="${safeImage}" alt="">
          <span class="media-fallback order-plate tone-${tone}" aria-hidden="true"></span>
        </span>
        <span class="order-picker-name">${safeTitle}</span>
        <span class="order-picker-cat">${safeCategory}</span>
      </span>
      <span class="order-picker-price">${escapeHtml(formatPrice(product.Price))}</span>
    `;

    if (window.OutlineUI) {
      window.OutlineUI.attachImageFallbacks(valueEl);
    }
  }

  function renderPickerMenu() {
    const { list } = getPickerElements();
    const selectedId = Number(document.getElementById('order-product')?.value || 0);
    if (!list) {
      return;
    }

    list.innerHTML = availableProducts
      .map((item) => {
        const tone = getToneKey(item);
        const isSelected = item.ProductID === selectedId;
        const safeTitle = escapeHtml(item.Title);
        const safeCategory = escapeHtml(item.CategoryName || 'Коллекция');

        return `
          <button
            type="button"
            class="order-picker-option"
            role="option"
            data-product-id="${Number(item.ProductID)}"
            aria-selected="${isSelected ? 'true' : 'false'}"
          >
            <span class="order-picker-thumb has-fallback">
              <img src="${escapeHtml(item.ImageURL || '')}" alt="${safeTitle}">
              <span class="media-fallback order-plate tone-${tone}" aria-hidden="true"></span>
            </span>
            <span class="order-picker-option-info">
              <span class="order-picker-option-title">${safeTitle}</span>
              <span class="order-picker-option-cat">${safeCategory}</span>
            </span>
            <span class="order-picker-option-right">
              <span class="order-picker-price">${escapeHtml(formatPrice(item.Price))}</span>
              <svg class="order-picker-check" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M3.5 8.5L6.5 11.5L12.5 5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </span>
          </button>
        `;
      })
      .join('');

    if (window.OutlineUI) {
      window.OutlineUI.attachImageFallbacks(list);
    }

    measurePickerMetrics();
  }

  function smoothstep01(t) {
    const u = Math.max(0, Math.min(1, t));
    return u * u * (3 - 2 * u);
  }

  function clearPickerTimers() {
    clearTimeout(pickerFocusTimer);
    pickerFocusTimer = null;
    clearTimeout(pickerCommitTimer);
    pickerCommitTimer = null;
  }

  function measurePickerMetrics() {
    const { slot, shell, listInner } = getPickerElements();
    if (!slot || !shell) {
      return null;
    }

    const slotRect = slot.getBoundingClientRect();
    const wClosed = Math.max(120, Math.round(slotRect.width));
    const hClosed = Math.max(46, Math.round(slotRect.height || 50));

    const safeMargin = window.innerWidth <= 640 ? 8 : 12;
    const maxExtraPerSide = Math.max(
      0,
      Math.min(slotRect.left - safeMargin, window.innerWidth - slotRect.right - safeMargin)
    );
    const peakPerSide = Math.min(25, maxExtraPerSide);
    const settledPerSide = Math.min(11, Math.round(peakPerSide * 0.45));
    const extraScale = peakPerSide / 25;

    const wOpen = wClosed + settledPerSide * 2;
    const wPeak = wClosed + peakPerSide * 2;

    shell.style.setProperty('--picker-settled-w', `${wOpen}px`);
    shell.style.setProperty('--picker-slot-h', `${hClosed}px`);
    slot.style.setProperty('--picker-slot-h', `${hClosed}px`);

    const naturalH = listInner
      ? Math.ceil(listInner.offsetHeight || 320)
      : 320;
    const isMobileCompact = window.innerWidth <= 519;
    const maxOpenH = isMobileCompact
      ? Math.min(Math.round(window.innerHeight * 0.52), 340)
      : 404;
    const hOpen = Math.max(hClosed + 24, Math.min(naturalH, maxOpenH));

    pickerSpring.wClosed = wClosed;
    pickerSpring.hClosed = hClosed;
    pickerSpring.wOpen = wOpen;
    pickerSpring.hOpen = hOpen;
    pickerSpring.wPeak = wPeak;
    pickerSpring.peakPerSide = peakPerSide;
    pickerSpring.settledPerSide = settledPerSide;
    pickerSpring.extraScale = extraScale;

    return {
      wClosed,
      hClosed,
      wOpen,
      hOpen,
      wPeak,
      peakPerSide,
      settledPerSide,
      extraScale,
    };
  }

  function applyPickerShellFrame(w, h, pH, sheenP = 0) {
    const { picker, shell } = getPickerElements();
    if (!shell) {
      return;
    }

    if (pickerState === 'CLOSED') {
      shell.style.removeProperty('--picker-w');
      shell.style.removeProperty('--picker-h');
      shell.style.removeProperty('--picker-dx');
      shell.style.setProperty('--picker-y', '0px');
      shell.style.setProperty('--picker-r', '8px');
      shell.style.setProperty('--morph-p', '0');
      shell.style.setProperty('--closed-bg-alpha', '1');
      shell.style.setProperty('--bubble-alpha', '0');
      shell.style.setProperty('--solid-alpha', '0');
      shell.style.setProperty('--sheen-alpha', '0');
      shell.style.setProperty('--sheen-y', '-110%');
      if (picker) {
        picker.classList.remove('is-open', 'is-animating');
      }
      return;
    }

    const clampedPH = Math.max(0, Math.min(1, pH));
    const breathSpan = Math.max(1, pickerSpring.wPeak - pickerSpring.wOpen);
    const breathExtraRatio = Math.max(0, Math.min(1, (w - pickerSpring.wOpen) / breathSpan));
    const radius = 8 + 14 * clampedPH + 4 * clampedPH * breathExtraRatio;
    const liftY = -4 * clampedPH;
    const dx = (pickerSpring.wClosed - w) / 2;

    shell.style.setProperty('--picker-w', `${w.toFixed(2)}px`);
    shell.style.setProperty('--picker-h', `${h.toFixed(2)}px`);
    shell.style.setProperty('--picker-dx', `${dx.toFixed(2)}px`);
    shell.style.setProperty('--picker-y', `${liftY.toFixed(2)}px`);
    shell.style.setProperty('--picker-r', `${radius.toFixed(2)}px`);
    shell.style.setProperty('--morph-p', clampedPH.toFixed(4));
    shell.style.setProperty('--closed-bg-alpha', pickerSpring.closedBgAlpha.toFixed(4));
    shell.style.setProperty('--bubble-alpha', pickerSpring.bubbleAlpha.toFixed(4));
    shell.style.setProperty('--solid-alpha', pickerSpring.solidAlpha.toFixed(4));

    if (sheenP > 0 && sheenP < 1) {
      const sheenY = -110 + 225 * sheenP;
      const sheenAlpha = Math.sin(sheenP * Math.PI) * 0.92;
      shell.style.setProperty('--sheen-y', `${sheenY.toFixed(1)}%`);
      shell.style.setProperty('--sheen-alpha', sheenAlpha.toFixed(4));
    } else {
      shell.style.setProperty('--sheen-alpha', '0');
      shell.style.setProperty('--sheen-y', '-110%');
    }
  }

  function applyWaveStaggers(mode) {
    const { listWrap, list } = getPickerElements();
    if (!list) {
      return;
    }
    const options = Array.from(list.querySelectorAll('.order-picker-option'));
    if (options.length === 0) {
      return;
    }

    if (mode === 'open') {
      options.forEach((opt, idx) => {
        const delay = Math.min(130, idx * 24);
        opt.style.setProperty('--enter-delay', `${delay}ms`);
        opt.style.removeProperty('--exit-delay');
      });
      return;
    }

    const viewTop = listWrap ? listWrap.scrollTop : 0;
    const viewBottom = listWrap ? viewTop + (listWrap.clientHeight || 404) : 404;
    const visibleOptions = options.filter((opt) => {
      const top = opt.offsetTop;
      const bottom = top + opt.offsetHeight;
      return bottom > viewTop && top < viewBottom;
    });

    const targets = visibleOptions.length > 0 ? visibleOptions : options.slice(0, 6);
    const count = targets.length;
    const stepDelay = count > 1 ? Math.min(12, Math.floor(45 / (count - 1))) : 0;

    options.forEach((opt) => {
      opt.style.setProperty('--exit-delay', '0ms');
    });

    for (let i = count - 1; i >= 0; i -= 1) {
      const revOrder = count - 1 - i;
      const delay = Math.min(45, revOrder * stepDelay);
      targets[i].style.setProperty('--exit-delay', `${delay}ms`);
    }
  }

  function triggerSummarySwapVisuals() {
    const mediaBox = document.getElementById('order-summary-media');
    const metaBox = document.querySelector('#order-summary-content .order-summary-meta');

    [mediaBox, metaBox].forEach((el) => {
      if (!el) {
        return;
      }
      el.classList.remove('is-swap-animating');
      void el.offsetWidth;
      el.classList.add('is-swap-animating');
    });
  }

  function flushPendingSummarySwap() {
    if (!pendingSummarySwap) {
      return;
    }
    const { product, animate } = pendingSummarySwap;
    pendingSummarySwap = null;
    updateSummaryMedia(product);
    updateSummary(false);
    if (animate) {
      triggerSummarySwapVisuals();
    }
  }

  function stepPickerSpring(now) {
    if (!pickerSpring.lastTime) {
      pickerSpring.lastTime = now;
    }
    const dt = Math.min(0.032, Math.max(0.001, (now - pickerSpring.lastTime) / 1000));
    pickerSpring.lastTime = now;

    const isOpeningFlow = pickerState === 'OPENING' || pickerState === 'OPEN' || pickerState === 'COMMITTING';
    const kW = isOpeningFlow ? 78 : 260;
    const cW = isOpeningFlow ? 17.66 : 32.2;
    const kH = isOpeningFlow ? 145 : 260;
    const cH = isOpeningFlow ? 22.8 : 32.2;

    const maxSubStep = 0.004;
    let remaining = dt;
    while (remaining > 0) {
      const hStep = Math.min(maxSubStep, remaining);
      const aw = kW * (pickerSpring.targetW - pickerSpring.w) - cW * pickerSpring.vw;
      pickerSpring.vw += aw * hStep;
      pickerSpring.w += pickerSpring.vw * hStep;

      const ah = kH * (pickerSpring.targetH - pickerSpring.h) - cH * pickerSpring.vh;
      pickerSpring.vh += ah * hStep;
      pickerSpring.h += pickerSpring.vh * hStep;

      remaining -= hStep;
    }

    if (!isOpeningFlow) {
      if (pickerSpring.h < pickerSpring.hClosed) {
        pickerSpring.h = pickerSpring.hClosed;
        if (pickerSpring.vh < 0) pickerSpring.vh = 0;
      }
      if (pickerSpring.w < pickerSpring.wClosed) {
        pickerSpring.w = pickerSpring.wClosed;
        if (pickerSpring.vw < 0) pickerSpring.vw = 0;
      }
    }

    const spanH = Math.max(1, pickerSpring.hOpen - pickerSpring.hClosed);
    const pH = Math.max(0, Math.min(1, (pickerSpring.h - pickerSpring.hClosed) / spanH));
    let sheenP = 0;

    const { picker, shell, trigger, listWrap, list } = getPickerElements();

    if (isOpeningFlow) {
      pickerSpring.openElapsed += dt * 1000;
      const tMs = pickerSpring.openElapsed;

      // Фаза A (0..175ms): чистый прозрачный пузырь; Фаза B (175..385ms): затвердевание
      pickerSpring.closedBgAlpha = Math.max(0, 1 - tMs / 80);

      if (tMs < 175) {
        pickerSpring.solidAlpha = 0;
        pickerSpring.bubbleAlpha = 1;
      } else {
        const solidU = smoothstep01((tMs - 175) / 210);
        pickerSpring.solidAlpha = Math.max(pickerSpring.solidAlpha, solidU);
        pickerSpring.bubbleAlpha = 1 - 0.85 * pickerSpring.solidAlpha;
      }

      if (tMs < 280) {
        sheenP = tMs / 280;
      }

      // Фаза C: рождение товаров только после прохождения порога матовой подложки
      if (!pickerSpring.itemsRevealed && pickerSpring.solidAlpha >= 0.28) {
        pickerSpring.itemsRevealed = true;
        if (shell) {
          applyWaveStaggers('open');
          shell.classList.remove('is-wave-closing');
          shell.classList.add('is-wave-open');
        }
      }

      if (shell && !shell.classList.contains('is-settled-open') && pH >= 0.985 && pickerSpring.solidAlpha >= 0.98) {
        shell.classList.add('is-settled-open');
      }
    } else {
      pickerSpring.closeElapsed += dt * 1000;
      // Быстрое расплавление твёрдого матового стекла обратно в мыльный пузырь (~125ms)
      pickerSpring.solidAlpha = Math.max(0, pickerSpring.solidAlpha - dt / 0.125);

      if (pH >= 0.28) {
        pickerSpring.bubbleAlpha = Math.min(1, pickerSpring.bubbleAlpha + dt / 0.105);
        pickerSpring.closedBgAlpha = 0;
      } else {
        const landRatio = Math.max(0, Math.min(1, pH / 0.28));
        pickerSpring.bubbleAlpha = landRatio;
        pickerSpring.closedBgAlpha = 1 - landRatio;

        if (!pickerSpring.revealedTriggerOnClose && trigger) {
          pickerSpring.revealedTriggerOnClose = true;
          trigger.classList.remove('is-trigger-hidden', 'is-face-staging');
        }
        if (!pickerSpring.summaryBeatFired) {
          pickerSpring.summaryBeatFired = true;
          flushPendingSummarySwap();
        }
      }
    }

    const geometrySettled =
      Math.abs(pickerSpring.targetW - pickerSpring.w) < 0.2 &&
      Math.abs(pickerSpring.vw) < 1.5 &&
      Math.abs(pickerSpring.targetH - pickerSpring.h) < 0.25 &&
      Math.abs(pickerSpring.vh) < 1.5;

    const opticsSettled = isOpeningFlow
      ? pickerSpring.solidAlpha >= 0.999 && pickerSpring.closedBgAlpha <= 0.001
      : pickerSpring.closedBgAlpha >= 0.999 && pickerSpring.solidAlpha <= 0.001 && pickerSpring.bubbleAlpha <= 0.001;

    if (geometrySettled && opticsSettled) {
      pickerSpring.w = pickerSpring.targetW;
      pickerSpring.vw = 0;
      pickerSpring.h = pickerSpring.targetH;
      pickerSpring.vh = 0;
      pickerSpring.rafId = null;
      pickerSpring.lastTime = 0;

      if (isOpeningFlow) {
        if (pickerState === 'OPENING') {
          pickerState = 'OPEN';
        }
        pickerSpring.closedBgAlpha = 0;
        pickerSpring.solidAlpha = 1;
        pickerSpring.bubbleAlpha = 0.15;
        applyPickerShellFrame(pickerSpring.wOpen, pickerSpring.hOpen, 1, 0);
        if (shell) {
          shell.classList.add('is-settled-open', 'is-open-interactive');
          if (!pickerSpring.itemsRevealed) {
            pickerSpring.itemsRevealed = true;
            applyWaveStaggers('open');
            shell.classList.add('is-wave-open');
          }
        }
        if (picker) {
          picker.classList.remove('is-animating');
        }
      } else {
        pickerState = 'CLOSED';
        pickerSpring.closedBgAlpha = 1;
        pickerSpring.bubbleAlpha = 0;
        pickerSpring.solidAlpha = 0;
        applyPickerShellFrame(pickerSpring.wClosed, pickerSpring.hClosed, 0, 0);
        if (trigger) {
          trigger.classList.remove('is-trigger-hidden', 'is-face-staging');
        }
        if (!pickerSpring.summaryBeatFired) {
          pickerSpring.summaryBeatFired = true;
          flushPendingSummarySwap();
        }
        if (shell) {
          shell.classList.remove(
            'is-wave-closing',
            'is-wave-open',
            'is-settled-open',
            'is-open-interactive'
          );
        }
        if (list) {
          list.classList.remove('is-committing');
          list.querySelectorAll('.order-picker-option.is-selecting').forEach((el) => {
            el.classList.remove('is-selecting');
          });
        }
        if (listWrap) {
          listWrap.scrollTop = 0;
        }
        if (picker) {
          picker.classList.remove('is-animating', 'is-open');
        }
      }
      return;
    }

    applyPickerShellFrame(pickerSpring.w, pickerSpring.h, pH, sheenP);
    pickerSpring.rafId = requestAnimationFrame(stepPickerSpring);
  }

  function initProductPickerState() {
    const { listWrap } = getPickerElements();
    if (listWrap) {
      listWrap.setAttribute('aria-hidden', 'true');
    }
    const metrics = measurePickerMetrics();
    if (metrics) {
      pickerSpring.w = metrics.wClosed;
      pickerSpring.h = metrics.hClosed;
      pickerSpring.targetW = metrics.wClosed;
      pickerSpring.targetH = metrics.hClosed;
      applyPickerShellFrame(metrics.wClosed, metrics.hClosed, 0, 0);
    }
  }

  function scrollOptionIntoView(optionEl) {
    const { listWrap } = getPickerElements();
    if (!listWrap || !optionEl) {
      return;
    }
    const optTop = optionEl.offsetTop;
    const optBottom = optTop + optionEl.offsetHeight;
    const viewTop = listWrap.scrollTop;
    const viewHeight = listWrap.clientHeight || pickerSpring.hOpen || 360;
    const viewBottom = viewTop + viewHeight;

    if (optTop < viewTop + 8) {
      listWrap.scrollTop = Math.max(0, optTop - 8);
    } else if (optBottom > viewBottom - 8) {
      listWrap.scrollTop = optBottom - viewHeight + 8;
    }
  }

  function openPickerMenu({ focusOption = false } = {}) {
    const { picker, shell, trigger, listWrap, list } = getPickerElements();
    if (!trigger || !shell || !listWrap || !list || trigger.disabled) {
      return;
    }

    clearPickerTimers();

    if (pendingSummarySwap) {
      flushPendingSummarySwap();
    }

    const metrics = measurePickerMetrics();
    if (!metrics) {
      return;
    }

    const wasClosed = pickerState === 'CLOSED';
    if (wasClosed) {
      pickerSpring.w = metrics.wClosed;
      pickerSpring.h = metrics.hClosed;
      pickerSpring.vw = 0;
      pickerSpring.vh = 0;
      pickerSpring.openElapsed = 0;
      pickerSpring.closedBgAlpha = 1;
      pickerSpring.bubbleAlpha = 1;
      pickerSpring.solidAlpha = 0;
      pickerSpring.itemsRevealed = false;
      listWrap.scrollTop = 0;
    } else {
      // Перехват из CLOSING: сохраняем текущую W/H/скорости и плавно донадуваем
      if (pickerSpring.solidAlpha > 0) {
        pickerSpring.openElapsed = 175 + Math.round(pickerSpring.solidAlpha * 210);
      } else {
        pickerSpring.openElapsed = 0;
        pickerSpring.itemsRevealed = false;
      }
      pickerSpring.bubbleAlpha = Math.max(pickerSpring.bubbleAlpha, 1 - 0.85 * pickerSpring.solidAlpha);
    }

    pickerState = 'OPENING';
    pickerSpring.targetW = metrics.wOpen;
    pickerSpring.targetH = metrics.hOpen;
    pickerSpring.revealedTriggerOnClose = false;
    pickerSpring.summaryBeatFired = true;

    trigger.setAttribute('aria-expanded', 'true');
    listWrap.setAttribute('aria-hidden', 'false');

    if (picker) {
      picker.classList.add('is-open', 'is-animating');
    }

    list.classList.remove('is-committing');
    list.querySelectorAll('.order-picker-option.is-selecting').forEach((el) => {
      el.classList.remove('is-selecting');
    });

    shell.classList.remove('is-wave-closing', 'is-settled-open');
    shell.classList.add('is-open-interactive');

    trigger.classList.remove('is-face-staging');
    trigger.classList.add('is-trigger-hidden');

    if (isReducedMotion()) {
      if (pickerSpring.rafId !== null) {
        cancelAnimationFrame(pickerSpring.rafId);
        pickerSpring.rafId = null;
      }
      pickerSpring.w = metrics.wOpen;
      pickerSpring.h = metrics.hOpen;
      pickerSpring.vw = 0;
      pickerSpring.vh = 0;
      pickerSpring.closedBgAlpha = 0;
      pickerSpring.bubbleAlpha = 0;
      pickerSpring.solidAlpha = 1;
      pickerSpring.itemsRevealed = true;
      pickerState = 'OPEN';
      shell.classList.add('is-wave-open', 'is-settled-open');
      if (picker) {
        picker.classList.remove('is-animating');
      }
      applyPickerShellFrame(metrics.wOpen, metrics.hOpen, 1, 0);
    } else {
      if (pickerSpring.itemsRevealed) {
        applyWaveStaggers('open');
        shell.classList.add('is-wave-open');
      } else {
        shell.classList.remove('is-wave-open');
      }

      const openExtra = Math.max(0, metrics.wOpen - metrics.wClosed);
      const currentExtra = Math.max(0, pickerSpring.w - metrics.wClosed);
      const breathRatio =
        openExtra > 0
          ? Math.max(0, Math.min(1, 1 - currentExtra / openExtra))
          : 1;
      pickerSpring.vw = Math.max(pickerSpring.vw, 1105 * metrics.extraScale * breathRatio);

      applyPickerShellFrame(
        pickerSpring.w,
        pickerSpring.h,
        Math.max(0, Math.min(1, (pickerSpring.h - metrics.hClosed) / Math.max(1, metrics.hOpen - metrics.hClosed))),
        0
      );

      if (pickerSpring.rafId === null) {
        pickerSpring.lastTime = 0;
        pickerSpring.rafId = requestAnimationFrame(stepPickerSpring);
      }
    }

    if (focusOption) {
      const selectedOpt =
        list.querySelector('.order-picker-option[aria-selected="true"]') ||
        list.querySelector('.order-picker-option');
      if (selectedOpt) {
        pickerFocusTimer = setTimeout(() => {
          pickerFocusTimer = null;
          if (pickerState === 'OPENING' || pickerState === 'OPEN') {
            selectedOpt.focus({ preventScroll: true });
            scrollOptionIntoView(selectedOpt);
          }
        }, 0);
      }
    }
  }

  function closePickerMenu(restoreFocus = false, { committingSelected = false } = {}) {
    const { picker, shell, trigger, listWrap, list } = getPickerElements();
    if (!trigger || !shell || !listWrap) {
      return;
    }

    const wasCommitting = pickerState === 'COMMITTING';
    clearPickerTimers();

    if (pickerState === 'CLOSED' || (pickerState === 'CLOSING' && !restoreFocus)) {
      return;
    }

    if (!committingSelected && list) {
      list.classList.remove('is-committing');
      list.querySelectorAll('.order-picker-option.is-selecting').forEach((el) => {
        el.classList.remove('is-selecting');
      });
    }
    if ((wasCommitting || !committingSelected) && pendingSummarySwap && !committingSelected) {
      pendingSummarySwap = null;
    }

    if (listWrap.contains(document.activeElement)) {
      document.activeElement.blur();
    }

    trigger.setAttribute('aria-expanded', 'false');
    listWrap.setAttribute('aria-hidden', 'true');

    if (restoreFocus) {
      pickerFocusTimer = setTimeout(() => {
        pickerFocusTimer = null;
        if (pickerState === 'CLOSING' || pickerState === 'CLOSED') {
          trigger.focus({ preventScroll: true });
        }
      }, 0);
    }

    if (isReducedMotion()) {
      if (pickerSpring.rafId !== null) {
        cancelAnimationFrame(pickerSpring.rafId);
        pickerSpring.rafId = null;
      }
      pickerState = 'CLOSED';
      pickerSpring.w = pickerSpring.wClosed;
      pickerSpring.h = pickerSpring.hClosed;
      pickerSpring.vw = 0;
      pickerSpring.vh = 0;
      pickerSpring.closedBgAlpha = 1;
      pickerSpring.bubbleAlpha = 0;
      pickerSpring.solidAlpha = 0;
      pickerSpring.itemsRevealed = false;
      shell.classList.remove(
        'is-wave-open',
        'is-wave-closing',
        'is-settled-open',
        'is-open-interactive'
      );
      if (list) {
        list.classList.remove('is-committing');
        list.querySelectorAll('.order-picker-option.is-selecting').forEach((el) => {
          el.classList.remove('is-selecting');
        });
      }
      trigger.classList.remove('is-trigger-hidden', 'is-face-staging');
      flushPendingSummarySwap();
      if (listWrap) {
        listWrap.scrollTop = 0;
      }
      applyPickerShellFrame(pickerSpring.wClosed, pickerSpring.hClosed, 0, 0);
      return;
    }

    pickerState = 'CLOSING';
    pickerSpring.closeElapsed = 0;
    pickerSpring.targetW = pickerSpring.wClosed;
    pickerSpring.targetH = pickerSpring.hClosed;
    pickerSpring.revealedTriggerOnClose = false;
    pickerSpring.summaryBeatFired = !pendingSummarySwap;

    const spanH = Math.max(1, pickerSpring.hOpen - pickerSpring.hClosed);
    const currentP = Math.max(
      0,
      Math.min(1, (pickerSpring.h - pickerSpring.hClosed) / spanH)
    );

    if (picker) {
      picker.classList.add('is-animating');
    }

    shell.classList.remove('is-settled-open', 'is-open-interactive', 'is-wave-open');
    pickerSpring.itemsRevealed = false;

    if (currentP <= 0.28) {
      pickerSpring.revealedTriggerOnClose = true;
      trigger.classList.remove('is-trigger-hidden', 'is-face-staging');
      if (!pickerSpring.summaryBeatFired) {
        pickerSpring.summaryBeatFired = true;
        flushPendingSummarySwap();
      }
    } else {
      trigger.classList.add('is-trigger-hidden', 'is-face-staging');
    }

    applyWaveStaggers('close');
    shell.classList.add('is-wave-closing');

    if (pickerSpring.rafId === null) {
      pickerSpring.lastTime = 0;
      pickerSpring.rafId = requestAnimationFrame(stepPickerSpring);
    }
  }

  function commitProductSelection(productId, { restoreFocus = false, fromOptionEl = null } = {}) {
    const { list } = getPickerElements();
    if (pickerState !== 'OPENING' && pickerState !== 'OPEN' && pickerState !== 'COMMITTING') {
      return;
    }

    clearPickerTimers();
    pickerState = 'COMMITTING';

    const nextId = Number(productId);
    const prevId = Number(document.getElementById('order-product')?.value || 0);
    const isChanged = prevId !== nextId;

    if (list) {
      list.querySelectorAll('.order-picker-option.is-selecting').forEach((el) => {
        el.classList.remove('is-selecting');
      });
      const targetOpt =
        fromOptionEl ||
        list.querySelector(`.order-picker-option[data-product-id="${nextId}"]`);
      if (targetOpt) {
        targetOpt.classList.add('is-selecting');
      }
      list.classList.add('is-committing');
    }

    const captureDelay = isReducedMotion() ? 0 : 85;

    const executePhase2 = () => {
      pickerCommitTimer = null;
      if (pickerState !== 'COMMITTING') {
        return;
      }
      const nextProduct =
        availableProducts.find((item) => item.ProductID === nextId) || null;

      if (!isChanged) {
        closePickerMenu(restoreFocus, { committingSelected: true });
        return;
      }

      selectProductById(nextId, null, { deferSummarySwap: !isReducedMotion() });
      if (!isReducedMotion()) {
        pendingSummarySwap = { product: nextProduct, animate: true };
      }

      closePickerMenu(restoreFocus, { committingSelected: true });
    };

    if (captureDelay === 0) {
      executePhase2();
    } else {
      pickerCommitTimer = setTimeout(executePhase2, captureDelay);
    }
  }

  function handlePickerResize() {
    const metrics = measurePickerMetrics();
    if (!metrics) {
      return;
    }

    if (pickerState === 'CLOSED') {
      pickerSpring.w = metrics.wClosed;
      pickerSpring.h = metrics.hClosed;
      pickerSpring.targetW = metrics.wClosed;
      pickerSpring.targetH = metrics.hClosed;
      applyPickerShellFrame(metrics.wClosed, metrics.hClosed, 0, 0);
      return;
    }

    if (pickerState === 'OPENING' || pickerState === 'OPEN' || pickerState === 'COMMITTING') {
      pickerSpring.targetW = metrics.wOpen;
      pickerSpring.targetH = metrics.hOpen;
      if (pickerState === 'OPEN' && pickerSpring.rafId === null) {
        pickerSpring.w = metrics.wOpen;
        pickerSpring.h = metrics.hOpen;
        applyPickerShellFrame(metrics.wOpen, metrics.hOpen, 1, 0);
      }
    } else if (pickerState === 'CLOSING') {
      pickerSpring.targetW = metrics.wClosed;
      pickerSpring.targetH = metrics.hClosed;
    }
  }

  function selectProductById(productId, preferredSize = null, { deferSummarySwap = false } = {}) {
    const hiddenInput = document.getElementById('order-product');
    const product =
      availableProducts.find((item) => item.ProductID === Number(productId)) ||
      null;

    if (hiddenInput) {
      hiddenInput.value = product ? String(product.ProductID) : '';
    }

    clearFieldError('productId');
    renderPickerTrigger(product);

    const list = document.getElementById('product-picker-list');
    if (list) {
      list.querySelectorAll('.order-picker-option').forEach((opt) => {
        const match = Number(opt.dataset.productId) === (product ? product.ProductID : -1);
        opt.setAttribute('aria-selected', String(match));
      });
    }

    applySmartSizeRule(product, preferredSize);
    if (!deferSummarySwap) {
      updateSummary(true);
    }
  }

  /* ========================================================================
     Сводка и анимация итоговой суммы
     ======================================================================== */
  function animatePriceText(el, targetValue) {
    if (!el) {
      return;
    }

    if (priceAnimRaf !== null) {
      cancelAnimationFrame(priceAnimRaf);
      priceAnimRaf = null;
    }

    if (targetValue === null || targetValue === undefined) {
      displayedTotal = null;
      el.textContent = '—';
      return;
    }

    const prefersReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;

    if (prefersReducedMotion || displayedTotal === null) {
      displayedTotal = targetValue;
      el.textContent = formatPrice(targetValue);
      return;
    }

    const startValue = displayedTotal;
    if (startValue === targetValue) {
      el.textContent = formatPrice(targetValue);
      return;
    }

    const duration = 240;
    const startTime = performance.now();

    const step = (now) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startValue + (targetValue - startValue) * eased;
      displayedTotal = current;
      el.textContent = formatPrice(current);

      if (progress < 1) {
        priceAnimRaf = requestAnimationFrame(step);
      } else {
        displayedTotal = targetValue;
        el.textContent = formatPrice(targetValue);
        priceAnimRaf = null;
      }
    };

    priceAnimRaf = requestAnimationFrame(step);
  }

  function updateSummaryMedia(product) {
    const mediaBox = document.getElementById('order-summary-media');
    if (!mediaBox) {
      return;
    }

    mediaBox.classList.remove('is-loaded', 'is-fallback');

    if (!product) {
      mediaBox.innerHTML = '<div class="order-summary-thumb-empty">—</div>';
      return;
    }

    const tone = getToneKey(product);
    const safeTitle = escapeHtml(product.Title);
    const safeImage = escapeHtml(product.ImageURL || '');

    mediaBox.innerHTML = `
      <img src="${safeImage}" alt="${safeTitle}">
      <div class="media-fallback order-plate tone-${tone}" aria-hidden="true">
        <span class="order-plate-mark">OUTLINE</span>
      </div>
    `;

    if (window.OutlineUI) {
      window.OutlineUI.attachImageFallbacks(mediaBox);
    }
  }

  function updateSummary(forceMediaRefresh = false) {
    const product = getSelectedProduct();
    const size = getSelectedRadioValue('size', 'M');
    const rawQty = getQuantityValue();
    const safeQty =
      Number.isInteger(rawQty) && rawQty >= 1 && rawQty <= 10 ? rawQty : 1;
    const payment = getSelectedRadioValue(
      'paymentMethod',
      'Картой при получении'
    );
    const hiddenDate = document.getElementById('order-date')?.value || '';

    if (forceMediaRefresh) {
      updateSummaryMedia(product);
    }

    const categoryEl = document.getElementById('summary-category');
    const titleEl = document.getElementById('summary-title');
    const unitEl = document.getElementById('summary-unit-price');
    const sizeEl = document.getElementById('summary-size');
    const qtyEl = document.getElementById('summary-qty');
    const dateEl = document.getElementById('summary-date');
    const paymentEl = document.getElementById('summary-payment');
    const formulaEl = document.getElementById('summary-calc-formula');
    const totalEl = document.getElementById('summary-total-price');

    if (categoryEl) {
      categoryEl.textContent = product
        ? product.CategoryName
        : 'Модель';
    }
    if (titleEl) {
      titleEl.textContent = product
        ? product.Title
        : 'Выберите модель из коллекции';
    }
    if (unitEl) {
      unitEl.textContent = product ? `${formatPrice(product.Price)} / ед.` : '—';
    }
    if (sizeEl) {
      sizeEl.textContent = size;
    }
    if (qtyEl) {
      qtyEl.textContent = `${safeQty} шт.`;
    }
    if (dateEl) {
      const selectedDay = availableDates.find((d) => d.key === selectedDateKey);
      dateEl.textContent =
        selectedDay && selectedTime
          ? `${selectedDay.dateLabel}, ${selectedTime}`
          : hiddenDate
            ? formatRussianDateTime(hiddenDate)
            : '—';
    }
    if (paymentEl) {
      paymentEl.textContent = payment;
    }
    if (formulaEl) {
      formulaEl.textContent = product
        ? `${formatPrice(product.Price)} × ${safeQty}`
        : '—';
    }

    animatePriceText(totalEl, product ? product.Price * safeQty : null);
  }

  function getOrderAlertSlot() {
    return document.getElementById('order-form-error-slot');
  }

  function showOrderAlert(message) {
    const slot = getOrderAlertSlot();
    if (!slot) {
      return;
    }
    if (window.OutlineUI && typeof window.OutlineUI.showLiquidAlert === 'function') {
      window.OutlineUI.showLiquidAlert(slot, message);
    }
  }

  function hideOrderAlert() {
    isOrderServerError = false;
    lastOrderErrorFields = [];
    lastOrderAlertKind = null;
    const slot = getOrderAlertSlot();
    if (!slot) {
      return;
    }
    if (window.OutlineUI && typeof window.OutlineUI.hideLiquidAlert === 'function') {
      window.OutlineUI.hideLiquidAlert(slot);
    }
  }

  function fillUserDataIfEmpty(eventOrOptions) {
    const user = window.OutlineAPI ? window.OutlineAPI.getUser() : null;
    if (!user) {
      return;
    }

    const fromAuthEvent = Boolean(
      eventOrOptions &&
        typeof eventOrOptions === 'object' &&
        eventOrOptions.type === 'outline:auth-changed'
    );
    const nameInput = document.getElementById('order-name');
    const phoneInput = document.getElementById('order-phone');

    let nameReady = false;
    let phoneReady = false;

    if (nameInput && user.FullName) {
      const shouldFillName =
        nameInput.value.trim() === '' ||
        (fromAuthEvent && nameInput.classList.contains('is-field-invalid'));
      if (shouldFillName) {
        nameInput.value = user.FullName;
      }
      const nameCheck =
        window.OutlineUI && typeof window.OutlineUI.validateFullName === 'function'
          ? window.OutlineUI.validateFullName(nameInput.value)
          : { ok: nameInput.value.trim().length >= 2 };
      if (nameCheck.ok) {
        clearFieldInvalidMark('clientName');
        nameReady = true;
      }
    }

    if (phoneInput && user.Phone) {
      const shouldFillPhone =
        phoneInput.value.trim() === '' ||
        (fromAuthEvent && phoneInput.classList.contains('is-field-invalid'));
      if (shouldFillPhone) {
        const phoneCheck =
          window.OutlineUI && typeof window.OutlineUI.validateRuPhone === 'function'
            ? window.OutlineUI.validateRuPhone(user.Phone, { required: false })
            : null;
        if (phoneCheck && phoneCheck.ok && phoneCheck.normalized) {
          phoneInput.value = phoneCheck.normalized;
        } else if (
          window.OutlineUI &&
          typeof window.OutlineUI.formatRuPhoneValue === 'function'
        ) {
          phoneInput.value = window.OutlineUI.formatRuPhoneValue(user.Phone);
        } else {
          phoneInput.value = user.Phone;
        }
        if (orderPhoneMask) {
          orderPhoneMask.sync();
        }
      }
      const currentPhoneCheck =
        window.OutlineUI && typeof window.OutlineUI.validateRuPhone === 'function'
          ? window.OutlineUI.validateRuPhone(phoneInput.value, { required: true })
          : { ok: Boolean(phoneInput.value.trim()) };
      if (currentPhoneCheck.ok) {
        clearFieldInvalidMark('clientPhone');
        phoneReady = true;
      }
    }

    if (nameReady || phoneReady || fromAuthEvent) {
      const onlyContactErrors =
        lastOrderErrorFields.length > 0 &&
        lastOrderErrorFields.every(
          (key) => key === 'clientName' || key === 'clientPhone'
        );
      if (
        !hasRemainingInvalidFields() ||
        (fromAuthEvent &&
          (onlyContactErrors || lastOrderAlertKind === 'contact'))
      ) {
        hideOrderAlert();
      }
    }
  }

  function getFieldElement(fieldKey) {
    const map = {
      productId: document.getElementById('product-picker-shell'),
      clientName: document.getElementById('order-name'),
      clientPhone: document.getElementById('order-phone'),
      orderDate: document.getElementById('order-time-slots'),
      quantity: document.getElementById('order-quantity'),
      paymentMethod: document.getElementById('order-payment-group'),
      comment: document.getElementById('order-comment'),
      size: document.getElementById('order-size-group'),
    };
    return map[fieldKey] || null;
  }

  function focusFieldElement(fieldKey) {
    if (fieldKey === 'orderDate') {
      const target =
        document.querySelector('#order-time-slots .order-time-chip:not(:disabled)') ||
        document.getElementById('order-time-slots');
      if (target && typeof target.focus === 'function') {
        target.focus({ preventScroll: true });
      }
      return;
    }
    if (fieldKey === 'size') {
      const target =
        document.querySelector('input[name="size"]:not(:disabled)') ||
        document.getElementById('order-size-group');
      if (target && typeof target.focus === 'function') {
        target.focus({ preventScroll: true });
      }
      return;
    }
    if (fieldKey === 'paymentMethod') {
      const target =
        document.querySelector('input[name="paymentMethod"]:checked') ||
        document.querySelector('input[name="paymentMethod"]');
      if (target && typeof target.focus === 'function') {
        target.focus({ preventScroll: true });
      }
      return;
    }
    if (fieldKey === 'productId') {
      const target = document.getElementById('product-picker-trigger');
      if (target && typeof target.focus === 'function') {
        target.focus({ preventScroll: true });
      }
      return;
    }
    const el = getFieldElement(fieldKey);
    if (el && typeof el.focus === 'function') {
      el.focus({ preventScroll: true });
    }
  }

  function hasRemainingInvalidFields() {
    const form = document.getElementById('order-form');
    return Boolean(form && form.querySelector('.is-field-invalid, .is-invalid'));
  }

  function showFieldError(fieldKey, _message, { focus = false } = {}) {
    const inputEl = getFieldElement(fieldKey);
    if (inputEl) {
      if (window.OutlineUI && typeof window.OutlineUI.markFieldInvalid === 'function') {
        window.OutlineUI.markFieldInvalid(inputEl, { focus: false, nudge: true });
      } else {
        inputEl.classList.add('is-invalid', 'is-field-invalid');
      }
    }
    if (focus) {
      focusFieldElement(fieldKey);
    }
  }

  function clearFieldInvalidMark(fieldKey) {
    const errorEl = document.getElementById(`error-${fieldKey}`);
    const inputEl = getFieldElement(fieldKey);
    if (errorEl) {
      errorEl.textContent = '';
      errorEl.hidden = true;
    }
    if (inputEl) {
      inputEl.classList.remove('is-invalid');
      if (window.OutlineUI && typeof window.OutlineUI.clearFieldInvalid === 'function') {
        window.OutlineUI.clearFieldInvalid(inputEl);
      } else {
        inputEl.classList.remove('is-field-invalid', 'is-field-nudging');
      }
    }
  }

  function clearFieldError(fieldKey) {
    clearFieldInvalidMark(fieldKey);
    if (isOrderServerError) {
      hideOrderAlert();
      return;
    }
    if (!hasRemainingInvalidFields()) {
      hideOrderAlert();
    }
  }

  function clearAllFieldErrors({ preserveAlert = false } = {}) {
    isOrderServerError = false;
    if (!preserveAlert) {
      lastOrderErrorFields = [];
      lastOrderAlertKind = null;
    }
    [
      'productId',
      'size',
      'quantity',
      'clientName',
      'clientPhone',
      'orderDate',
      'paymentMethod',
      'comment',
    ].forEach(clearFieldInvalidMark);
    if (!preserveAlert) {
      hideOrderAlert();
    }
  }

  function validateOrderPayload() {
    clearAllFieldErrors({ preserveAlert: true });

    const productInput = document.getElementById('order-product');
    const nameInput = document.getElementById('order-name');
    const phoneInput = document.getElementById('order-phone');
    const dateInput = document.getElementById('order-date');
    const commentInput = document.getElementById('order-comment');

    const productId = Number(productInput?.value || 0);
    const rawName = nameInput?.value || '';
    const clientNameTrimmed = rawName.trim();
    const rawPhone = phoneInput?.value || '';
    const clientPhoneTrimmed = rawPhone.trim();
    const cleanedDigits = clientPhoneTrimmed.replace(/[\s()+-]/g, '');
    const size = getSelectedRadioValue('size', '');
    const selectedProduct =
      availableProducts.find((p) => p.ProductID === productId) || null;
    const quantity = getQuantityValue();
    const paymentMethod = getSelectedRadioValue('paymentMethod', '');
    const rawDate = (dateInput?.value || '').trim();
    const parsedDate = rawDate ? new Date(rawDate) : null;
    const comment = (commentInput?.value || '').trim();

    const errors = {};

    if (
      !Number.isInteger(productId) ||
      productId <= 0 ||
      !availableProducts.some((p) => p.ProductID === productId)
    ) {
      errors.productId = 'Выберите доступную модель из списка.';
    }

    if (!ALLOWED_SIZES.includes(size)) {
      errors.size = 'Выберите корректный размер.';
    } else if (selectedProduct) {
      if (isAccessoryProduct(selectedProduct) && size !== 'One Size') {
        applySmartSizeRule(selectedProduct);
        updateSummary(false);
        errors.size = 'Для аксессуаров доступен только размер One Size.';
      } else if (!isAccessoryProduct(selectedProduct) && size === 'One Size') {
        applySmartSizeRule(selectedProduct);
        updateSummary(false);
        errors.size = 'Выберите размер одежды: XS, S, M, L или XL.';
      }
    }

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
      errors.quantity = 'Количество должно быть целым числом от 1 до 10.';
    }

    if (!parsedDate || Number.isNaN(parsedDate.getTime())) {
      errors.orderDate = 'Выберите день и время визита.';
    } else if (parsedDate.getTime() < Date.now() - 60 * 1000) {
      errors.orderDate = 'Выбранное время уже прошло. Выберите другой слот.';
    }

    const nameCheck =
      window.OutlineUI && typeof window.OutlineUI.validateFullName === 'function'
        ? window.OutlineUI.validateFullName(rawName)
        : {
            ok: clientNameTrimmed.length >= 2 && clientNameTrimmed.length <= 80,
            normalized: clientNameTrimmed,
            error: 'Имя должно содержать от 2 до 80 символов.',
          };
    if (!nameCheck.ok) {
      errors.clientName = nameCheck.error;
    }

    const phoneCheck =
      window.OutlineUI && typeof window.OutlineUI.validateRuPhone === 'function'
        ? window.OutlineUI.validateRuPhone(rawPhone, { required: true })
        : {
            ok: Boolean(clientPhoneTrimmed) && /^\d{10,15}$/.test(cleanedDigits),
            normalized: clientPhoneTrimmed,
            error: 'Укажите корректный номер телефона: +7 (9XX) XXX-XX-XX.',
          };
    if (!phoneCheck.ok) {
      errors.clientPhone = phoneCheck.error;
    }

    if (!ALLOWED_PAYMENT_METHODS.includes(paymentMethod)) {
      errors.paymentMethod = 'Выберите способ оплаты.';
    }

    if (comment.length > 500) {
      errors.comment = 'Комментарий не должен превышать 500 символов.';
    }

    const errorKeys = Object.keys(errors);
    if (errorKeys.length > 0) {
      lastOrderErrorFields = errorKeys.slice();
      errorKeys.forEach((key, idx) =>
        showFieldError(key, errors[key], { focus: idx === 0 })
      );
      const useMergedContactMsg =
        Boolean(errors.clientName) &&
        Boolean(errors.clientPhone) &&
        !clientNameTrimmed &&
        !clientPhoneTrimmed;
      const alertMessage = useMergedContactMsg
        ? 'Укажите имя и номер телефона для оформления брони.'
        : errors[errorKeys[0]];
      lastOrderAlertKind =
        useMergedContactMsg ||
        errorKeys[0] === 'clientName' ||
        errorKeys[0] === 'clientPhone'
          ? 'contact'
          : 'other';
      showOrderAlert(alertMessage);
      return null;
    }

    hideOrderAlert();
    return {
      productId,
      clientName: nameCheck.normalized,
      clientPhone: phoneCheck.normalized,
      size,
      quantity,
      paymentMethod,
      orderDate: parsedDate.toISOString(),
      comment: comment || null,
    };
  }

  function renderOrderSuccess(order) {
    const layout = document.getElementById('order-layout');
    const notice = document.getElementById('order-notice');
    const successBox = document.getElementById('order-success');
    const codeEl = document.getElementById('success-code');
    const statusEl = document.getElementById('success-status');
    const titleEl = document.getElementById('success-title');
    const detailsEl = document.getElementById('success-details');
    const step2TitleEl = document.getElementById('success-step2-title');
    const step2TextEl = document.getElementById('success-step2-text');
    const step3TextEl = document.getElementById('success-step3-text');

    if (layout) layout.hidden = true;
    if (notice) notice.hidden = true;
    if (codeEl) codeEl.textContent = `Бронь №${order.OrderID} подтверждена`;
    if (statusEl) statusEl.textContent = order.StatusName || 'Новый';
    if (titleEl) titleEl.textContent = `Заказ №${order.OrderID} оформлен`;

    const isAccessoryOrder =
      order.CategoryName === 'Аксессуары' ||
      order.Size === 'One Size' ||
      isAccessoryProduct(availableProducts.find((p) => p.ProductID === order.ProductID));

    if (step2TitleEl) {
      step2TitleEl.textContent = isAccessoryOrder
        ? 'Осмотр перед оплатой'
        : 'Спокойная примерка';
    }
    if (step2TextEl) {
      step2TextEl.textContent = isAccessoryOrder
        ? 'Мы бережно подготовим и проверим изделие к вашему визиту в шоурум.'
        : 'В примерочной вещь уже будет отпарена; при желании принесём соседний размер.';
    }
    if (step3TextEl) {
      step3TextEl.textContent = isAccessoryOrder
        ? 'Оплачиваете картой или наличными только после личного осмотра изделия.'
        : 'Оплачиваете картой или наличными только в том случае, если всё идеально село.';
    }

    if (detailsEl) {
      const rows = [
        ['Модель', order.ProductTitle || '—'],
        ['Размер', order.Size || '—'],
        ['Количество', `${order.Quantity} шт.`],
        ['Итоговая сумма', formatPrice(order.TotalPrice)],
        ['Самовывоз', formatRussianDateTime(order.OrderDate)],
        ['Способ оплаты', order.PaymentMethod || '—'],
        ['Шоурум', 'Москва, ул. Большая Никитская, 24'],
      ];

      detailsEl.innerHTML = rows
        .map(
          ([label, val]) => `
            <div class="order-success-row">
              <dt>${escapeHtml(label)}</dt>
              <dd>${escapeHtml(val)}</dd>
            </div>
          `
        )
        .join('');
    }

    if (successBox) {
      successBox.hidden = false;
      successBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function resetFormForAnotherOrder() {
    const form = document.getElementById('order-form');
    const layout = document.getElementById('order-layout');
    const successBox = document.getElementById('order-success');
    const commentCounter = document.getElementById('order-comment-count');
    const sizeHint = document.getElementById('order-size-hint');

    if (form) form.reset();
    clearAllFieldErrors();
    setRadioValue('paymentMethod', 'Картой при получении');
    syncPaymentCardSelection();
    if (sizeHint) sizeHint.hidden = true;

    const qtyInput = document.getElementById('order-quantity');
    if (qtyInput) qtyInput.value = '1';
    updateQuantityButtons();

    initVisitSchedule();

    if (commentCounter) commentCounter.textContent = '0 / 500';

    selectProductById(null, 'M');
    fillUserDataIfEmpty();

    if (successBox) successBox.hidden = true;
    if (layout) layout.hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function loadAvailableProducts() {
    const trigger = document.getElementById('product-picker-trigger');
    const submitBtn = document.getElementById('order-submit-btn');
    const summarySkeleton = document.getElementById('order-summary-skeleton');
    const summaryContent = document.getElementById('order-summary-content');
    const loadErrorBox = document.getElementById('order-load-error');
    const loadErrorText = document.getElementById('order-load-error-text');
    const layout = document.getElementById('order-layout');
    const notice = document.getElementById('order-notice');

    if (loadController) {
      loadController.abort();
    }
    loadController = new AbortController();
    const { signal } = loadController;

    if (loadErrorBox) loadErrorBox.hidden = true;
    if (layout) layout.hidden = false;
    if (summarySkeleton) summarySkeleton.hidden = false;
    if (summaryContent) summaryContent.hidden = true;
    if (trigger) trigger.disabled = true;
    if (submitBtn) submitBtn.disabled = true;

    try {
      const products = await window.OutlineAPI.getProducts(
        { onlyInStock: true },
        signal
      );

      if (signal.aborted) {
        return;
      }

      availableProducts = Array.isArray(products) ? products : [];
      if (trigger) {
        trigger.disabled = false;
      }
      renderPickerMenu();

      const params = new URLSearchParams(window.location.search);
      const rawProductParam = params.get('productId');
      const rawSizeParam = params.get('size');

      if (rawProductParam !== null && rawProductParam.trim() !== '') {
        const requestedId = Number(rawProductParam);
        const matched = availableProducts.find(
          (item) => item.ProductID === requestedId
        );
        if (matched) {
          selectProductById(matched.ProductID, rawSizeParam);
          if (notice) notice.hidden = true;
        } else {
          selectProductById(null);
          const msg =
            'Выбранная модель временно отсутствует в наличии. Пожалуйста, выберите другую доступную вещь.';
          if (notice) {
            notice.textContent = msg;
            notice.hidden = false;
          }
          if (window.OutlineUI) {
            window.OutlineUI.showToast(msg, 'info');
          }
        }
      } else {
        selectProductById(null, rawSizeParam);
      }

      if (summarySkeleton) summarySkeleton.hidden = true;
      if (summaryContent) summaryContent.hidden = false;
      if (submitBtn) submitBtn.disabled = false;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return;
      }
      if (layout) layout.hidden = true;
      if (loadErrorText) {
        loadErrorText.textContent =
          err.message || 'Не удалось загрузить список доступных моделей.';
      }
      if (loadErrorBox) loadErrorBox.hidden = false;
    }
  }

  function bindEvents() {
    const form = document.getElementById('order-form');
    const picker = document.getElementById('product-picker');
    const pickerTrigger = document.getElementById('product-picker-trigger');
    const pickerMenu = document.getElementById('product-picker-menu');
    const pickerGlassHead = document.getElementById('product-picker-glass-head');
    const pickerList = document.getElementById('product-picker-list');
    const dateChips = document.getElementById('order-date-chips');
    const timeSlots = document.getElementById('order-time-slots');
    const qtyInput = document.getElementById('order-quantity');
    const qtyMinus = document.getElementById('qty-minus');
    const qtyPlus = document.getElementById('qty-plus');
    const nameInput = document.getElementById('order-name');
    const phoneInput = document.getElementById('order-phone');
    const commentInput = document.getElementById('order-comment');
    const commentCounter = document.getElementById('order-comment-count');
    const retryBtn = document.getElementById('order-retry-btn');
    const anotherBtn = document.getElementById('order-another-btn');

    const pickerShell = document.getElementById('product-picker-shell');
    if (pickerTrigger && pickerShell && pickerMenu && pickerList) {
      pickerTrigger.addEventListener('click', () => {
        if (pickerState === 'OPENING' || pickerState === 'OPEN' || pickerState === 'COMMITTING') {
          closePickerMenu(false);
        } else {
          openPickerMenu({ focusOption: false });
        }
      });

      pickerShell.addEventListener('click', (e) => {
        if (pickerState === 'CLOSING' && !e.target.closest('#product-picker-trigger')) {
          openPickerMenu({ focusOption: false });
        }
      });

      pickerTrigger.addEventListener('keydown', (e) => {
        const isCurrentlyOpen = pickerState === 'OPENING' || pickerState === 'OPEN';
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (!isCurrentlyOpen) {
            openPickerMenu({ focusOption: true });
          } else {
            const firstOrSelected =
              pickerList.querySelector('.order-picker-option[aria-selected="true"]') ||
              pickerList.querySelector('.order-picker-option');
            if (firstOrSelected) {
              firstOrSelected.focus({ preventScroll: true });
              scrollOptionIntoView(firstOrSelected);
            }
          }
        } else if (e.key === 'Escape' && (isCurrentlyOpen || pickerState === 'COMMITTING')) {
          e.preventDefault();
          closePickerMenu(true);
        }
      });

      pickerMenu.addEventListener('keydown', (e) => {
        if (
          e.key === 'Escape' &&
          (pickerState === 'OPENING' || pickerState === 'OPEN' || pickerState === 'COMMITTING')
        ) {
          e.preventDefault();
          closePickerMenu(true);
        }
      });

      pickerList.addEventListener('click', (e) => {
        const option = e.target.closest('.order-picker-option');
        if (!option) {
          return;
        }
        commitProductSelection(Number(option.dataset.productId), {
          restoreFocus: true,
          fromOptionEl: option,
        });
      });

      pickerList.addEventListener('keydown', (e) => {
        const options = Array.from(
          pickerList.querySelectorAll('.order-picker-option')
        );
        if (options.length === 0) {
          return;
        }
        const currentIndex = options.indexOf(document.activeElement);

        if (e.key === 'ArrowDown') {
          e.preventDefault();
          const next = options[(currentIndex + 1) % options.length];
          next.focus({ preventScroll: true });
          scrollOptionIntoView(next);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          const prev = options[(currentIndex - 1 + options.length) % options.length];
          prev.focus({ preventScroll: true });
          scrollOptionIntoView(prev);
        } else if (e.key === 'Home') {
          e.preventDefault();
          options[0].focus({ preventScroll: true });
          scrollOptionIntoView(options[0]);
        } else if (e.key === 'End') {
          e.preventDefault();
          const last = options[options.length - 1];
          last.focus({ preventScroll: true });
          scrollOptionIntoView(last);
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          const focusedOption = options[currentIndex];
          if (focusedOption) {
            commitProductSelection(Number(focusedOption.dataset.productId), {
              restoreFocus: true,
              fromOptionEl: focusedOption,
            });
          }
        }
      });

      document.addEventListener(
        'pointerdown',
        (e) => {
          if (
            (pickerState === 'OPENING' ||
              pickerState === 'OPEN' ||
              pickerState === 'COMMITTING') &&
            !pickerShell.contains(e.target)
          ) {
            closePickerMenu(false);
          }
        },
        true
      );
    }

    window.addEventListener('resize', handlePickerResize, { passive: true });
    const pickerSlot = document.getElementById('product-picker-slot');
    if (pickerSlot && typeof ResizeObserver === 'function') {
      const slotObserver = new ResizeObserver(() => {
        handlePickerResize();
      });
      slotObserver.observe(pickerSlot);
    }

    if (dateChips) {
      dateChips.addEventListener('click', (e) => {
        const chip = e.target.closest('.order-date-chip');
        if (!chip) {
          return;
        }
        triggerTapHalo(chip);
        const nextKey = chip.dataset.dateKey || '';
        if (nextKey === selectedDateKey) {
          return;
        }
        selectedDateKey = nextKey;
        clearFieldError('orderDate');
        syncDateChipsUI();
        syncTimeSlotsUI();
        syncHiddenOrderDate();
        updateSummary(false);
      });
    }

    if (timeSlots) {
      timeSlots.addEventListener('click', (e) => {
        const slotBtn = e.target.closest('.order-time-chip');
        if (!slotBtn || slotBtn.disabled) {
          return;
        }
        triggerTapHalo(slotBtn);
        const nextTime = slotBtn.dataset.time || '15:00';
        if (nextTime === selectedTime) {
          return;
        }
        selectedTime = nextTime;
        clearFieldError('orderDate');
        syncTimeSlotsUI();
        syncHiddenOrderDate();
        updateSummary(false);
      });
    }

    document.querySelectorAll('input[name="size"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        if (radio.disabled) {
          return;
        }
        clearFieldError('size');
        syncSizePillSelection();
        triggerTapHalo(radio.closest('label'));
        updateSummary(false);
      });
    });

    document
      .querySelectorAll('input[name="paymentMethod"]')
      .forEach((radio) => {
        radio.addEventListener('change', () => {
          clearFieldError('paymentMethod');
          syncPaymentCardSelection();
          triggerTapHalo(radio.closest('label'));
          updateSummary(false);
        });
      });

    if (qtyMinus && qtyInput) {
      qtyMinus.addEventListener('click', () => {
        if (qtyMinus.disabled) {
          return;
        }
        const current = getQuantityValue();
        const safeCurrent = Number.isInteger(current) ? current : 1;
        const next = Math.max(1, safeCurrent - 1);
        triggerTapHalo(qtyMinus);
        if (next !== safeCurrent) {
          qtyInput.value = String(next);
          triggerQuantityBump();
          clearFieldError('quantity');
          updateQuantityButtons();
          updateSummary(false);
        }
      });
    }

    if (qtyPlus && qtyInput) {
      qtyPlus.addEventListener('click', () => {
        if (qtyPlus.disabled) {
          return;
        }
        const current = getQuantityValue();
        const safeCurrent = Number.isInteger(current) ? current : 1;
        const next = Math.min(10, safeCurrent + 1);
        triggerTapHalo(qtyPlus);
        if (next !== safeCurrent) {
          qtyInput.value = String(next);
          triggerQuantityBump();
          clearFieldError('quantity');
          updateQuantityButtons();
          updateSummary(false);
        }
      });
    }

    if (qtyInput) {
      qtyInput.addEventListener('input', () => {
        clearFieldError('quantity');
        updateQuantityButtons();
        updateSummary(false);
      });
    }

    if (nameInput) {
      nameInput.addEventListener('input', () => clearFieldError('clientName'));
    }

    if (phoneInput) {
      if (
        window.OutlineUI &&
        typeof window.OutlineUI.attachRuPhoneMask === 'function'
      ) {
        orderPhoneMask = window.OutlineUI.attachRuPhoneMask(phoneInput);
      }
      phoneInput.addEventListener('input', () => clearFieldError('clientPhone'));
    }

    if (commentInput && commentCounter) {
      commentInput.addEventListener('input', () => {
        clearFieldError('comment');
        commentCounter.textContent = `${commentInput.value.length} / 500`;
      });
    }

    if (retryBtn) {
      retryBtn.addEventListener('click', loadAvailableProducts);
    }

    if (anotherBtn) {
      anotherBtn.addEventListener('click', resetFormForAnotherOrder);
    }

    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = validateOrderPayload();
        if (!payload) {
          return;
        }

        const submitBtn = document.getElementById('order-submit-btn');
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Оформляем...';
        }

        try {
          const response = await window.OutlineAPI.createOrder(payload);
          if (window.OutlineUI) {
            window.OutlineUI.showToast(
              response.message || 'Заказ успешно оформлен.',
              'success'
            );
          }
          renderOrderSuccess(response.order);
        } catch (err) {
          const detailEntries =
            err && err.details && typeof err.details === 'object'
              ? Object.entries(err.details)
              : [];
          if (detailEntries.length > 0) {
            isOrderServerError = false;
            lastOrderErrorFields = detailEntries.map(([fieldKey]) => fieldKey);
            const firstDetailKey = lastOrderErrorFields[0];
            lastOrderAlertKind =
              firstDetailKey === 'clientName' || firstDetailKey === 'clientPhone'
                ? 'contact'
                : 'other';
            detailEntries.forEach(([fieldKey, message], idx) => {
              showFieldError(fieldKey, message, { focus: idx === 0 });
            });
          } else {
            isOrderServerError = true;
            lastOrderErrorFields = [];
            lastOrderAlertKind = 'other';
          }
          showOrderAlert(
            (detailEntries[0] && detailEntries[0][1]) ||
              (err && err.message) ||
              'Не удалось оформить заказ.'
          );
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Подтвердить бронь';
          }
        }
      });
    }

    window.addEventListener('outline:auth-changed', fillUserDataIfEmpty);
  }

  document.addEventListener('DOMContentLoaded', () => {
    initProductPickerState();
    initVisitSchedule();
    updateQuantityButtons();
    syncSizePillSelection();
    syncPaymentCardSelection();
    initTactileControls();
    fillUserDataIfEmpty();
    bindEvents();
    loadAvailableProducts();
  });
})();
