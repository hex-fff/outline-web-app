'use strict';

(() => {
  const MOBILE_QUERY = '(max-width: 959px)';

  let statuses = [];
  let allOrders = [];
  let activeStatusFilter = '';
  let searchQuery = '';
  let activeController = null;
  let loadSequence = 0;
  let pendingDeleteOrder = null;
  let activeStatusOrderId = null;
  let activeStatusTrigger = null;
  let popoverCloseTimer = null;
  let popoverOpenRaf = null;
  let popoverTransitionCleanup = null;
  let isStatusPatchPending = false;
  const statusUpdatedTimers = new WeakMap();
  let adminFilterController = null;
  let refreshDeg = 0;
  let isRefreshAnimating = false;
  let lastUpdatedFlashTimer = null;

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatPrice(price) {
    return `${new Intl.NumberFormat('ru-RU').format(Number(price) || 0)} ₽`;
  }

  function formatRussianDateTime(value) {
    if (!value) {
      return '—';
    }
    const date = new Date(value);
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

  function formatClockTime(date) {
    return new Intl.DateTimeFormat('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(date);
  }

  function sanitizeTelHref(phone) {
    return String(phone || '').replace(/[^+\d]/g, '');
  }

  function abortActiveRequest() {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
    loadSequence += 1;
  }

  function renderKpis() {
    const totalEl = document.getElementById('kpi-total');
    const newEl = document.getElementById('kpi-new');
    const readyEl = document.getElementById('kpi-ready');
    const sumEl = document.getElementById('kpi-active-sum');

    const totalCount = allOrders.length;
    const newCount = allOrders.filter(
      (o) => o.StatusID === 1 || o.StatusName === 'Новый'
    ).length;
    const readyCount = allOrders.filter(
      (o) => o.StatusID === 2 || o.StatusName === 'Готов к выдаче'
    ).length;
    const activeSum = allOrders
      .filter((o) => o.StatusName !== 'Отменён')
      .reduce((acc, o) => acc + (Number(o.TotalPrice) || 0), 0);

    if (totalEl) totalEl.textContent = String(totalCount);
    if (newEl) newEl.textContent = String(newCount);
    if (readyEl) readyEl.textContent = String(readyCount);
    if (sumEl) sumEl.textContent = formatPrice(activeSum);
  }

  function ensureFilterViewportWrapper(track) {
    if (!track) return null;
    let viewport = track.parentElement;
    if (viewport && viewport.classList.contains('admin-filter-track-viewport')) {
      return viewport;
    }
    viewport = document.createElement('div');
    viewport.className = 'admin-filter-track-viewport';
    if (track.parentNode) {
      track.parentNode.insertBefore(viewport, track);
      viewport.appendChild(track);
    }
    return viewport;
  }

  function initAdminLiquidFilters() {
    const track = document.getElementById('admin-status-tabs');
    if (!track) {
      return null;
    }

    if (adminFilterController) {
      adminFilterController.ensureLayers();
      adminFilterController.snapToActive();
      return adminFilterController;
    }

    const viewportEl = ensureFilterViewportWrapper(track);
    const reducedMotionQuery =
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)');
    const isReducedMotion = () =>
      Boolean(reducedMotionQuery && reducedMotionQuery.matches);

    const state = {
      x: 4,
      vx: 0,
      w: 0,
      vw: 0,
      targetX: 4,
      targetW: 0,
      bloom: 0,
      vBloom: 0,
      pressEnergy: 0,
      jumpPulse: 0,
      pulseUntil: 0,
      rafId: null,
      lastTime: 0,
      isPointerDown: false,
      isDragging: false,
      activePointerId: null,
      startClientX: 0,
      dragClientX: 0,
      hoveredBtn: null,
      suppressNextClick: false,
    };

    const getButtons = () =>
      Array.from(track.querySelectorAll('.admin-status-tab'));

    function ensureLayers() {
      ensureFilterViewportWrapper(track);
      const oldIndicator = track.querySelector('#admin-tabs-indicator');
      if (oldIndicator) {
        oldIndicator.remove();
      }

      let bgEl = track.querySelector('.admin-filter-glass-bg');
      if (!bgEl) {
        bgEl = document.createElement('span');
        bgEl.className = 'admin-filter-glass-bg';
        bgEl.setAttribute('aria-hidden', 'true');
        track.insertBefore(bgEl, track.firstChild);
      }

      let lensEl = track.querySelector('.admin-filter-glass-lens');
      if (!lensEl) {
        lensEl = document.createElement('span');
        lensEl.className = 'admin-filter-glass-lens';
        lensEl.setAttribute('aria-hidden', 'true');
        track.appendChild(lensEl);
      } else if (track.lastElementChild !== lensEl) {
        track.appendChild(lensEl);
      }

      return { bgEl, lensEl };
    }

    function writeGlassVars(x, w, sx, sy, mix) {
      track.style.setProperty('--glass-x', `${x.toFixed(2)}px`);
      track.style.setProperty('--glass-w', `${w.toFixed(2)}px`);
      track.style.setProperty('--glass-sx', sx.toFixed(4));
      track.style.setProperty('--glass-sy', sy.toFixed(4));
      track.style.setProperty('--glass-mix', mix.toFixed(4));
    }

    function clearHoveredState() {
      if (state.hoveredBtn) {
        state.hoveredBtn.classList.remove('is-lens-hovered');
        state.hoveredBtn = null;
      }
      getButtons().forEach((btn) => btn.classList.remove('is-lens-hovered'));
    }

    function setHoveredButton(btn) {
      if (state.hoveredBtn === btn) {
        return;
      }
      if (state.hoveredBtn) {
        state.hoveredBtn.classList.remove('is-lens-hovered');
      }
      state.hoveredBtn = btn || null;
      if (state.hoveredBtn) {
        state.hoveredBtn.classList.add('is-lens-hovered');
      }
    }

    function findButtonAtCenter(centerX) {
      const buttons = getButtons();
      if (buttons.length === 0) {
        return null;
      }
      let best = buttons[0];
      let bestDist = Infinity;
      for (let i = 0; i < buttons.length; i += 1) {
        const btn = buttons[i];
        const btnCenter = btn.offsetLeft + btn.offsetWidth / 2;
        const dist = Math.abs(centerX - btnCenter);
        if (dist < bestDist) {
          bestDist = dist;
          best = btn;
        }
      }
      return best;
    }

    function getActiveButton() {
      return (
        track.querySelector('.admin-status-tab.is-active') ||
        getButtons()[0] ||
        null
      );
    }

    function stopAnimationLoop() {
      if (state.rafId !== null) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
      state.lastTime = 0;
    }

    function snapToActive() {
      ensureLayers();
      const activeBtn = getActiveButton();
      if (!activeBtn || activeBtn.offsetWidth === 0) {
        track.classList.remove('is-glass-ready');
        return;
      }
      stopAnimationLoop();
      state.x = activeBtn.offsetLeft;
      state.targetX = state.x;
      state.vx = 0;
      state.w = activeBtn.offsetWidth;
      state.targetW = state.w;
      state.vw = 0;
      state.bloom = 0;
      state.vBloom = 0;
      state.pressEnergy = 0;
      state.jumpPulse = 0;
      state.pulseUntil = 0;
      writeGlassVars(state.x, state.w, 1, 1, 0);
      track.classList.add('is-glass-ready');
    }

    function syncDimensionsIfAnimating() {
      if (state.isDragging || state.isPointerDown) {
        return;
      }
      if (state.rafId === null) {
        snapToActive();
        return;
      }
      const activeBtn = getActiveButton();
      if (!activeBtn || activeBtn.offsetWidth === 0) {
        return;
      }
      state.targetX = activeBtn.offsetLeft;
      state.targetW = activeBtn.offsetWidth;
    }

    function step(now) {
      if (!state.lastTime) {
        state.lastTime = now;
      }
      const dt = Math.min(0.032, Math.max(0.001, (now - state.lastTime) / 1000));
      state.lastTime = now;

      const ax = 340 * (state.targetX - state.x) - 24 * state.vx;
      state.vx += ax * dt;
      state.x += state.vx * dt;

      const aw = 360 * (state.targetW - state.w) - 26 * state.vw;
      state.vw += aw * dt;
      state.w += state.vw * dt;

      const speedNorm = Math.min(1, Math.abs(state.vx) / 950);

      if (
        now > state.pulseUntil &&
        Math.abs(state.targetX - state.x) < 12 &&
        Math.abs(state.vx) < 110 &&
        !state.pressEnergy
      ) {
        state.jumpPulse = 0;
      } else if (now > state.pulseUntil) {
        state.jumpPulse = Math.max(0, state.jumpPulse - dt * 4.5);
      }

      const targetBloom = Math.min(
        1.08,
        Math.max(state.pressEnergy * 0.92, state.jumpPulse, speedNorm * 1.15)
      );
      const bloomDamping = targetBloom > state.bloom ? 20 : 26;
      const aBloom =
        300 * (targetBloom - state.bloom) - bloomDamping * state.vBloom;
      state.vBloom += aBloom * dt;
      state.bloom += state.vBloom * dt;

      const bloomClamped = Math.max(0, Math.min(1.15, state.bloom));
      const scaleY = 1 + bloomClamped * 0.30;
      const scaleX =
        1 + Math.min(0.16, speedNorm * 0.14 + bloomClamped * 0.04);
      const glassMix = Math.max(0, Math.min(1, bloomClamped * 1.05));

      writeGlassVars(state.x, state.w, scaleX, scaleY, glassMix);

      const settled =
        !state.isPointerDown &&
        Math.abs(state.targetX - state.x) < 0.15 &&
        Math.abs(state.vx) < 1.5 &&
        Math.abs(state.targetW - state.w) < 0.15 &&
        Math.abs(state.vw) < 1.5 &&
        Math.abs(state.bloom) < 0.005 &&
        Math.abs(state.vBloom) < 0.05;

      if (settled) {
        state.x = state.targetX;
        state.w = state.targetW;
        state.vx = 0;
        state.vw = 0;
        state.bloom = 0;
        state.vBloom = 0;
        state.jumpPulse = 0;
        writeGlassVars(state.x, state.w, 1, 1, 0);
        state.rafId = null;
        state.lastTime = 0;
        return;
      }

      state.rafId = requestAnimationFrame(step);
    }

    function ensureAnimationLoop() {
      if (isReducedMotion()) {
        stopAnimationLoop();
        const activeBtn = getActiveButton();
        if (activeBtn && activeBtn.offsetWidth > 0) {
          state.x = activeBtn.offsetLeft;
          state.w = activeBtn.offsetWidth;
          state.targetX = state.x;
          state.targetW = state.w;
        }
        state.vx = 0;
        state.vw = 0;
        state.bloom = 0;
        state.vBloom = 0;
        state.pressEnergy = 0;
        state.jumpPulse = 0;
        writeGlassVars(state.x, state.w, 1, 1, 0);
        return;
      }
      if (state.rafId === null) {
        state.lastTime = 0;
        state.rafId = requestAnimationFrame(step);
      }
    }

    function jumpToButton(btn, options = {}) {
      if (!btn || btn.offsetWidth === 0) {
        snapToActive();
        return;
      }
      const { animate = true, fromDrag = false } = options;
      ensureLayers();

      if (!track.classList.contains('is-glass-ready') || !animate || isReducedMotion()) {
        snapToActive();
        return;
      }

      const nextX = btn.offsetLeft;
      const nextW = btn.offsetWidth;
      const dist = Math.abs(nextX - state.x);

      state.targetX = nextX;
      state.targetW = nextW;

      if (fromDrag) {
        state.jumpPulse = Math.max(state.jumpPulse, 0.35);
        state.pulseUntil = performance.now() + 90;
      } else {
        state.jumpPulse = dist > 100 ? 1.0 : dist > 10 ? 0.88 : 0.72;
        state.pulseUntil = performance.now() + 210;
      }

      ensureAnimationLoop();
    }

    function settleToButton(btn) {
      if (!btn || btn.offsetWidth === 0) {
        snapToActive();
        return;
      }
      state.targetX = btn.offsetLeft;
      state.targetW = btn.offsetWidth;
      state.jumpPulse = Math.max(state.jumpPulse, 0.35);
      state.pulseUntil = performance.now() + 90;
      ensureAnimationLoop();
    }

    function updateDragTarget(clientX) {
      const buttons = getButtons();
      if (buttons.length === 0) {
        return;
      }
      const firstBtn = buttons[0];
      const lastBtn = buttons[buttons.length - 1];
      const trackRect = track.getBoundingClientRect();
      const localX = clientX - trackRect.left;

      const minCenter = firstBtn.offsetLeft + firstBtn.offsetWidth / 2;
      const maxCenter = lastBtn.offsetLeft + lastBtn.offsetWidth / 2;

      let effectiveCenter = localX;
      if (localX < minCenter) {
        effectiveCenter = minCenter + Math.max(-24, (localX - minCenter) * 0.22);
      } else if (localX > maxCenter) {
        effectiveCenter = maxCenter + Math.min(24, (localX - maxCenter) * 0.22);
      }

      const hovered = findButtonAtCenter(effectiveCenter);
      setHoveredButton(hovered);

      const targetW = hovered ? hovered.offsetWidth : state.w;
      const minX = firstBtn.offsetLeft - 14;
      const maxX = lastBtn.offsetLeft + lastBtn.offsetWidth - targetW + 14;
      state.targetW = targetW;
      state.targetX = Math.max(minX, Math.min(maxX, effectiveCenter - targetW / 2));
      ensureAnimationLoop();
    }

    function finishPointerInteraction(clientX) {
      if (!state.isPointerDown) {
        return;
      }
      const pointerId = state.activePointerId;
      if (pointerId !== null) {
        try {
          if (track.hasPointerCapture(pointerId)) {
            track.releasePointerCapture(pointerId);
          }
        } catch (err) {
          // Ignore browsers without active pointer capture
        }
      }

      const wasDragging = state.isDragging;
      state.isPointerDown = false;
      state.isDragging = false;
      state.activePointerId = null;
      state.pressEnergy = 0;
      track.classList.remove('is-dragging');
      clearHoveredState();

      if (wasDragging) {
        const trackRect = track.getBoundingClientRect();
        const dropCenter =
          typeof clientX === 'number'
            ? clientX - trackRect.left
            : state.x + state.w / 2;
        const dropBtn = findButtonAtCenter(dropCenter) || getActiveButton();

        state.suppressNextClick = true;
        setTimeout(() => {
          state.suppressNextClick = false;
        }, 50);

        if (dropBtn) {
          selectStatusFilter(dropBtn.dataset.statusId || '', {
            animate: true,
            fromDrag: true,
          });
        }
        return;
      }

      ensureAnimationLoop();
    }

    track.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) {
        return;
      }
      const pressedBtn = e.target.closest('.admin-status-tab');
      if (!pressedBtn || !track.contains(pressedBtn)) {
        return;
      }

      state.isPointerDown = true;
      state.isDragging = false;
      state.activePointerId = e.pointerId;
      state.startClientX = e.clientX;
      state.dragClientX = e.clientX;
      if (!isReducedMotion()) {
        state.pressEnergy = 1;
        ensureAnimationLoop();
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!state.isPointerDown || e.pointerId !== state.activePointerId) {
        return;
      }
      state.dragClientX = e.clientX;

      if (!state.isDragging) {
        if (Math.abs(e.clientX - state.startClientX) < 5) {
          return;
        }
        state.isDragging = true;
        track.classList.add('is-dragging');
        if (!isReducedMotion()) {
          state.pressEnergy = 1;
        }
        try {
          track.setPointerCapture(e.pointerId);
        } catch (err) {
          // Ignore if element cannot capture pointer
        }
      }

      updateDragTarget(e.clientX);
    });

    window.addEventListener('pointerup', (e) => {
      if (!state.isPointerDown || e.pointerId !== state.activePointerId) {
        return;
      }
      finishPointerInteraction(e.clientX);
    });

    window.addEventListener('pointercancel', (e) => {
      if (!state.isPointerDown || e.pointerId !== state.activePointerId) {
        return;
      }
      finishPointerInteraction(state.dragClientX);
    });

    track.addEventListener('click', (e) => {
      if (state.suppressNextClick) {
        state.suppressNextClick = false;
        e.preventDefault();
        return;
      }
      const tab = e.target.closest('.admin-status-tab');
      if (!tab || !track.contains(tab)) {
        return;
      }
      selectStatusFilter(tab.dataset.statusId || '', { animate: true });
    });

    track.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') {
        return;
      }
      const current = e.target.closest('.admin-status-tab');
      if (!current) {
        return;
      }
      const buttons = getButtons();
      const idx = buttons.indexOf(current);
      if (idx === -1 || buttons.length < 2) {
        return;
      }
      e.preventDefault();
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      const nextBtn = buttons[(idx + delta + buttons.length) % buttons.length];
      nextBtn.focus();
      selectStatusFilter(nextBtn.dataset.statusId || '', { animate: true });
    });

    if (typeof ResizeObserver !== 'undefined') {
      const resizeObserver = new ResizeObserver(() => {
        syncDimensionsIfAnimating();
      });
      resizeObserver.observe(track);
      if (viewportEl && viewportEl !== track) {
        resizeObserver.observe(viewportEl);
      }
    }

    ensureLayers();
    snapToActive();

    adminFilterController = {
      ensureLayers,
      snapToActive,
      syncDimensionsIfAnimating,
      jumpToButton,
      settleToButton,
      scrollButtonIntoViewport(btn) {
        if (!btn) return;
        const vp = track.closest('.admin-filter-track-viewport');
        if (vp && vp.scrollWidth > vp.clientWidth + 4) {
          btn.scrollIntoView({
            behavior: 'smooth',
            inline: 'nearest',
            block: 'nearest',
          });
        }
      },
    };
    return adminFilterController;
  }

  function syncAdminFilterGlass(options = {}) {
    const { animate = false, fromDrag = false } = options;
    const controller = adminFilterController || initAdminLiquidFilters();
    if (!controller) {
      return;
    }
    const tabsEl = document.getElementById('admin-status-tabs');
    const activeBtn =
      tabsEl &&
      (tabsEl.querySelector('.admin-status-tab.is-active') ||
        tabsEl.querySelector('.admin-status-tab'));

    if (!animate) {
      controller.syncDimensionsIfAnimating();
      return;
    }
    if (activeBtn) {
      controller.jumpToButton(activeBtn, { animate: true, fromDrag });
    }
  }

  function renderStatusTabs(animateIndicator = false) {
    const tabsEl = document.getElementById('admin-status-tabs');
    if (!tabsEl) {
      return;
    }

    const controller = adminFilterController || initAdminLiquidFilters();
    const { lensEl } = controller ? controller.ensureLayers() : { lensEl: null };

    const countsByStatus = new Map();
    allOrders.forEach((order) => {
      countsByStatus.set(
        order.StatusID,
        (countsByStatus.get(order.StatusID) || 0) + 1
      );
    });

    const tabs = [
      { id: '', name: 'Все', count: allOrders.length },
      ...statuses.map((st) => ({
        id: String(st.StatusID),
        name: st.StatusName,
        count: countsByStatus.get(st.StatusID) || 0,
      })),
    ];

    const existingBtns = Array.from(tabsEl.querySelectorAll('.admin-status-tab'));
    const sameKeys =
      existingBtns.length === tabs.length &&
      existingBtns.every((btn, i) => btn.dataset.statusId === tabs[i].id);

    if (sameKeys) {
      existingBtns.forEach((btn, i) => {
        const tab = tabs[i];
        const isActive = activeStatusFilter === tab.id;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
        const countEl = btn.querySelector('.admin-tab-count');
        if (countEl) {
          countEl.textContent = `(${tab.count})`;
        }
      });
    } else {
      existingBtns.forEach((btn) => btn.remove());
      const html = tabs
        .map((tab) => {
          const isActive = activeStatusFilter === tab.id;
          return `
            <button
              type="button"
              class="admin-status-tab${isActive ? ' is-active' : ''}"
              role="tab"
              aria-selected="${isActive ? 'true' : 'false'}"
              data-status-id="${escapeHtml(tab.id)}"
            >
              <span>${escapeHtml(tab.name)}</span>
              <span class="admin-tab-count">(${tab.count})</span>
            </button>
          `;
        })
        .join('');
      if (lensEl && lensEl.parentNode === tabsEl) {
        lensEl.insertAdjacentHTML('beforebegin', html);
      } else {
        tabsEl.insertAdjacentHTML('beforeend', html);
      }
    }

    syncAdminFilterGlass({ animate: animateIndicator });
    requestAnimationFrame(() => syncAdminFilterGlass({ animate: false }));
  }

  function updateActiveTabState(nextStatusId, options = {}) {
    const { animate = true, fromDrag = false } = options;
    activeStatusFilter = nextStatusId;
    const tabsEl = document.getElementById('admin-status-tabs');
    if (!tabsEl) return;

    let activeBtn = null;
    tabsEl.querySelectorAll('.admin-status-tab').forEach((btn) => {
      const isActive = btn.dataset.statusId === activeStatusFilter;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      if (isActive) {
        activeBtn = btn;
      }
    });

    const controller = adminFilterController || initAdminLiquidFilters();
    if (controller && activeBtn) {
      controller.scrollButtonIntoViewport(activeBtn);
    }

    syncAdminFilterGlass({ animate, fromDrag });
  }

  function selectStatusFilter(nextStatusId, options = {}) {
    const { animate = true, fromDrag = false } = options;
    const normalized = String(nextStatusId || '');

    if (normalized === activeStatusFilter) {
      const controller = adminFilterController || initAdminLiquidFilters();
      const tabsEl = document.getElementById('admin-status-tabs');
      const activeBtn =
        tabsEl && tabsEl.querySelector('.admin-status-tab.is-active');
      if (controller && activeBtn) {
        if (fromDrag) {
          controller.jumpToButton(activeBtn, { animate: true, fromDrag: true });
        } else {
          controller.settleToButton(activeBtn);
        }
      }
      return;
    }

    updateActiveTabState(normalized, { animate, fromDrag });
    renderOrders();
  }

  function getFilteredOrders() {
    const query = searchQuery.trim().toLowerCase();

    return allOrders.filter((order) => {
      if (activeStatusFilter && String(order.StatusID) !== activeStatusFilter) {
        return false;
      }

      if (query) {
        const haystack = [
          `#${order.OrderID}`,
          String(order.OrderID),
          order.ClientName || '',
          order.ClientPhone || '',
          order.ProductTitle || '',
          order.CategoryName || '',
          order.Comment || '',
        ]
          .join(' ')
          .toLowerCase();

        if (!haystack.includes(query)) {
          return false;
        }
      }

      return true;
    });
  }

  function buildStatusTriggerHtml(order) {
    const orderId = Number(order.OrderID);
    const statusId = Number(order.StatusID);
    const safeStatusName = escapeHtml(order.StatusName);
    return `
      <button
        type="button"
        class="admin-status-trigger admin-status--${statusId}"
        data-action="open-status-menu"
        data-order-id="${orderId}"
        data-status-id="${statusId}"
        aria-haspopup="listbox"
        aria-expanded="false"
        aria-label="Изменить статус заказа #${orderId}: ${safeStatusName}"
      >
        <span class="admin-status-dot" aria-hidden="true"></span>
        <span class="admin-status-label">${safeStatusName}</span>
        <svg class="admin-status-chevron" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
    `;
  }

  function buildCommentHtml(comment) {
    if (!comment) {
      return '';
    }
    const safeComment = escapeHtml(comment);
    return `<div class="admin-comment" role="button" tabindex="0" aria-expanded="false" data-action="toggle-comment" title="${safeComment}"><span class="admin-comment-text">${safeComment}</span></div>`;
  }

  function buildTrashSvg() {
    return `
      <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M3.5 5.5H16.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M8 3.25H12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M5.5 5.5L6.25 15.25C6.32 16.23 7.14 17 8.12 17H11.88C12.86 17 13.68 16.23 13.75 15.25L14.5 5.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    `;
  }

  function renderDesktopTable(orders) {
    const rowsHtml = orders
      .map((order) => {
        const orderId = Number(order.OrderID);
        const safeTel = escapeHtml(sanitizeTelHref(order.ClientPhone));
        return `
          <tr data-order-row="${orderId}">
            <td>
              <span class="admin-order-id">#${orderId}</span>
              <span class="admin-sub-text admin-sub-text--mono">${escapeHtml(formatRussianDateTime(order.CreatedAt))}</span>
            </td>
            <td>
              <span class="admin-cell-main">${escapeHtml(order.ClientName)}</span>
              <a class="admin-phone-link" href="tel:${safeTel}">${escapeHtml(order.ClientPhone)}</a>
            </td>
            <td>
              <span class="admin-cell-main">${escapeHtml(order.ProductTitle)}</span>
              <span class="admin-sub-text">${escapeHtml(order.CategoryName)} · ${escapeHtml(order.Size)} · ${Number(order.Quantity)} шт.</span>
            </td>
            <td>
              <span class="admin-pickup-date">${escapeHtml(formatRussianDateTime(order.OrderDate))}</span>
              <span class="admin-sub-text">${escapeHtml(order.PaymentMethod)}</span>
              ${buildCommentHtml(order.Comment)}
            </td>
            <td>
              <span class="admin-amount">${escapeHtml(formatPrice(order.TotalPrice))}</span>
            </td>
            <td>
              ${buildStatusTriggerHtml(order)}
            </td>
            <td>
              <button
                type="button"
                class="admin-delete-btn"
                data-action="delete-order"
                data-order-id="${orderId}"
                aria-label="Удалить заказ #${orderId}"
              >${buildTrashSvg()}</button>
            </td>
          </tr>
        `;
      })
      .join('');

    return `
      <div class="admin-table-card">
        <div class="admin-table-scroll">
          <table class="admin-table">
            <thead>
              <tr>
                <th>Заказ</th>
                <th>Клиент</th>
                <th>Модель</th>
                <th>Самовывоз</th>
                <th>Сумма</th>
                <th>Статус</th>
                <th>Действия</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderMobileCards(orders) {
    const cardsHtml = orders
      .map((order) => {
        const orderId = Number(order.OrderID);
        const safeTel = escapeHtml(sanitizeTelHref(order.ClientPhone));
        return `
          <article class="admin-order-card" data-order-row="${orderId}">
            <div class="admin-card-head">
              <div>
                <span class="admin-order-id">#${orderId}</span>
                <span class="admin-sub-text admin-sub-text--mono">${escapeHtml(formatRussianDateTime(order.CreatedAt))}</span>
              </div>
              ${buildStatusTriggerHtml(order)}
            </div>

            <div class="admin-card-block">
              <div class="admin-card-model-row">
                <span class="admin-cell-main">${escapeHtml(order.ProductTitle)}</span>
                <span class="admin-amount">${escapeHtml(formatPrice(order.TotalPrice))}</span>
              </div>
              <span class="admin-sub-text">${escapeHtml(order.CategoryName)} · ${escapeHtml(order.Size)} · ${Number(order.Quantity)} шт.</span>
            </div>

            <div class="admin-card-block">
              <span class="admin-cell-main">${escapeHtml(order.ClientName)}</span>
              <a class="admin-phone-link" href="tel:${safeTel}">${escapeHtml(order.ClientPhone)}</a>
              <span class="admin-sub-text">Самовывоз: ${escapeHtml(formatRussianDateTime(order.OrderDate))}</span>
              <span class="admin-sub-text">${escapeHtml(order.PaymentMethod)}</span>
              ${buildCommentHtml(order.Comment)}
            </div>

            <div class="admin-card-actions">
              <button
                type="button"
                class="admin-card-delete-btn"
                data-action="delete-order"
                data-order-id="${orderId}"
                aria-label="Удалить заказ #${orderId}"
              >
                ${buildTrashSvg()}
                <span>Удалить заказ</span>
              </button>
            </div>
          </article>
        `;
      })
      .join('');

    return `<div class="admin-cards-list">${cardsHtml}</div>`;
  }

  function renderOrders() {
    closeStatusPopover({ immediate: true });

    const container = document.getElementById('orders-container');
    const emptyBox = document.getElementById('admin-empty');
    const emptyTitle = document.getElementById('admin-empty-title');
    const emptyText = document.getElementById('admin-empty-text');
    const resetBtn = document.getElementById('admin-reset-filters-btn');
    const errorBox = document.getElementById('admin-error');

    if (errorBox) {
      errorBox.hidden = true;
    }
    if (!container) {
      return;
    }

    const filtered = getFilteredOrders();
    if (filtered.length === 0) {
      container.innerHTML = '';
      const hasFilters = Boolean(activeStatusFilter || searchQuery.trim());
      if (emptyTitle) {
        emptyTitle.textContent = hasFilters
          ? 'Заказы не найдены'
          : 'Заказов пока нет';
      }
      if (emptyText) {
        emptyText.textContent = hasFilters
          ? 'Попробуйте выбрать другой статус или очистить строку поиска.'
          : 'Новые заявки на самовывоз появятся здесь сразу после оформления.';
      }
      if (resetBtn) {
        resetBtn.hidden = !hasFilters;
      }
      if (emptyBox) {
        emptyBox.hidden = false;
      }
      return;
    }

    if (emptyBox) {
      emptyBox.hidden = true;
    }

    const isMobile = window.matchMedia(MOBILE_QUERY).matches;
    container.innerHTML = isMobile
      ? renderMobileCards(filtered)
      : renderDesktopTable(filtered);
  }

  function renderSkeletons() {
    closeStatusPopover({ immediate: true });

    const container = document.getElementById('orders-container');
    const emptyBox = document.getElementById('admin-empty');
    const errorBox = document.getElementById('admin-error');
    if (emptyBox) emptyBox.hidden = true;
    if (errorBox) errorBox.hidden = true;
    if (!container) return;

    container.innerHTML = `
      <div class="admin-skeleton-list" aria-hidden="true">
        <div class="admin-skeleton-row"></div>
        <div class="admin-skeleton-row"></div>
        <div class="admin-skeleton-row"></div>
        <div class="admin-skeleton-row"></div>
      </div>
    `;
  }

  function waitMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function triggerLastUpdatedFlash(el) {
    if (!el) return;
    if (lastUpdatedFlashTimer !== null) {
      clearTimeout(lastUpdatedFlashTimer);
    }
    el.classList.remove('is-just-updated');
    void el.offsetWidth;
    el.classList.add('is-just-updated');
    lastUpdatedFlashTimer = setTimeout(() => {
      lastUpdatedFlashTimer = null;
      el.classList.remove('is-just-updated');
    }, 450);
  }

  async function loadDashboardData() {
    abortActiveRequest();
    activeController = new AbortController();
    const { signal } = activeController;
    const seq = loadSequence;

    const errorBox = document.getElementById('admin-error');
    const errorText = document.getElementById('admin-error-text');
    const lastUpdatedEl = document.getElementById('admin-last-updated');

    renderSkeletons();

    try {
      const [loadedStatuses, loadedOrders] = await Promise.all([
        window.OutlineAPI.request('/api/statuses', { signal }),
        window.OutlineAPI.request('/api/orders', { signal }),
      ]);

      if (signal.aborted || seq !== loadSequence) {
        return false;
      }

      statuses = Array.isArray(loadedStatuses) ? loadedStatuses : [];
      allOrders = Array.isArray(loadedOrders) ? loadedOrders : [];

      if (lastUpdatedEl) {
        lastUpdatedEl.textContent = `Обновлено в ${formatClockTime(new Date())}`;
        triggerLastUpdatedFlash(lastUpdatedEl);
      }

      renderKpis();
      renderStatusTabs(false);
      renderOrders();
      return true;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return false;
      }
      if (seq !== loadSequence) {
        return false;
      }
      if (err && (err.status === 401 || err.status === 403)) {
        if (err.status === 403) {
          showForbiddenGate(window.OutlineAPI.getUser());
        } else {
          showGuestGate();
        }
        return false;
      }

      const container = document.getElementById('orders-container');
      if (container) container.innerHTML = '';
      if (errorText) {
        errorText.textContent = err.message || 'Ошибка при загрузке заказов.';
      }
      if (errorBox) errorBox.hidden = false;
      return false;
    }
  }

  async function handleRefreshClick() {
    if (isRefreshAnimating) {
      return;
    }

    const refreshBtn = document.getElementById('admin-refresh-btn');
    if (!refreshBtn) {
      await loadDashboardData();
      return;
    }

    const reducedMotion = Boolean(
      window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );

    isRefreshAnimating = true;
    refreshBtn.classList.add('is-refreshing');
    refreshBtn.setAttribute('aria-busy', 'true');

    try {
      let loadDone = false;
      const loadPromise = loadDashboardData().finally(() => {
        loadDone = true;
      });

      if (reducedMotion) {
        await loadPromise;
      } else {
        refreshDeg += 360;
        refreshBtn.style.setProperty('--refresh-deg', `${refreshDeg}deg`);
        await waitMs(580);
        while (!loadDone) {
          refreshDeg += 360;
          refreshBtn.style.setProperty('--refresh-deg', `${refreshDeg}deg`);
          await waitMs(580);
        }
      }
    } finally {
      isRefreshAnimating = false;
      refreshBtn.classList.remove('is-refreshing');
      refreshBtn.removeAttribute('aria-busy');
    }
  }

  function showGuestGate() {
    abortActiveRequest();
    closeStatusPopover({ immediate: true });
    closeDeleteModal();
    const guest = document.getElementById('admin-gate-guest');
    const forbidden = document.getElementById('admin-gate-forbidden');
    const dashboard = document.getElementById('admin-dashboard');
    if (guest) guest.hidden = false;
    if (forbidden) forbidden.hidden = true;
    if (dashboard) dashboard.hidden = true;
  }

  function showForbiddenGate(user) {
    abortActiveRequest();
    closeStatusPopover({ immediate: true });
    closeDeleteModal();
    const guest = document.getElementById('admin-gate-guest');
    const forbidden = document.getElementById('admin-gate-forbidden');
    const dashboard = document.getElementById('admin-dashboard');
    const userText = document.getElementById('admin-forbidden-user');

    if (userText && user) {
      userText.textContent = `Вы вошли как ${user.FullName} (${user.Email}). Управление заказами доступно только администратору.`;
    }
    if (guest) guest.hidden = true;
    if (forbidden) forbidden.hidden = false;
    if (dashboard) dashboard.hidden = true;
  }

  function showDashboard() {
    const guest = document.getElementById('admin-gate-guest');
    const forbidden = document.getElementById('admin-gate-forbidden');
    const dashboard = document.getElementById('admin-dashboard');
    if (guest) guest.hidden = true;
    if (forbidden) forbidden.hidden = true;
    if (dashboard) dashboard.hidden = false;
    initAdminLiquidFilters();
    syncAdminFilterGlass({ animate: false });
    requestAnimationFrame(() => syncAdminFilterGlass({ animate: false }));
  }

  function syncAuthGate() {
    const token = window.OutlineAPI ? window.OutlineAPI.getToken() : null;
    const user = window.OutlineAPI ? window.OutlineAPI.getUser() : null;

    if (!token || !user) {
      showGuestGate();
      return;
    }

    if (user.Role !== 'admin') {
      showForbiddenGate(user);
      return;
    }

    showDashboard();
    loadDashboardData();
  }

  function pulseStatusTriggerUpdated(orderId) {
    const btn = document.querySelector(
      `#orders-container [data-action="open-status-menu"][data-order-id="${Number(orderId)}"]`
    );
    if (!btn) {
      return;
    }
    const prevTimer = statusUpdatedTimers.get(btn);
    if (prevTimer) {
      clearTimeout(prevTimer);
    }
    btn.classList.remove('is-status-updated');
    void btn.offsetWidth;
    btn.classList.add('is-status-updated');
    const timer = setTimeout(() => {
      btn.classList.remove('is-status-updated');
      statusUpdatedTimers.delete(btn);
    }, 450);
    statusUpdatedTimers.set(btn, timer);
  }

  function applyTriggerStatus(triggerEl, orderId, statusId, statusName) {
    if (!triggerEl) return;
    const isMenuOpen = triggerEl === activeStatusTrigger;
    triggerEl.className = `admin-status-trigger admin-status--${statusId}${isMenuOpen ? ' is-menu-open' : ''}`;
    triggerEl.dataset.statusId = String(statusId);
    triggerEl.setAttribute('aria-expanded', String(isMenuOpen));
    triggerEl.setAttribute(
      'aria-label',
      `Изменить статус заказа #${orderId}: ${statusName}`
    );
    const labelEl = triggerEl.querySelector('.admin-status-label');
    if (labelEl) {
      labelEl.textContent = statusName;
    }
  }

  function getStatusPopoverEl() {
    const popover = document.getElementById('admin-status-popover');
    if (popover && document.body && popover.parentElement !== document.body) {
      document.body.appendChild(popover);
    }
    return popover;
  }

  function clearPopoverTimers() {
    if (popoverOpenRaf !== null) {
      cancelAnimationFrame(popoverOpenRaf);
      popoverOpenRaf = null;
    }
    if (popoverCloseTimer !== null) {
      clearTimeout(popoverCloseTimer);
      popoverCloseTimer = null;
    }
    if (popoverTransitionCleanup) {
      popoverTransitionCleanup();
      popoverTransitionCleanup = null;
    }
  }

  function positionStatusPopover(triggerEl) {
    const popover = getStatusPopoverEl();
    if (!popover || !triggerEl) {
      return;
    }

    popover.classList.remove('is-open', 'is-updating');
    popover.style.transition = 'none';
    popover.style.visibility = 'hidden';
    popover.style.top = '0px';
    popover.style.left = '0px';
    popover.hidden = false;

    const rect = triggerEl.getBoundingClientRect();
    const popoverWidth = popover.offsetWidth || 212;
    const popoverHeight = popover.offsetHeight || 200;
    const GAP = 8;
    const EDGE = 10;

    const spaceBelow = window.innerHeight - rect.bottom - EDGE;
    const spaceAbove = rect.top - EDGE;

    let placement = 'bottom';
    let top;
    let originY = '0%';

    if (spaceBelow >= popoverHeight + GAP || spaceBelow >= spaceAbove) {
      placement = 'bottom';
      top = Math.min(window.innerHeight - popoverHeight - EDGE, rect.bottom + GAP);
      top = Math.max(EDGE, top);
      originY = '0%';
    } else {
      placement = 'top';
      top = Math.max(EDGE, rect.top - popoverHeight - GAP);
      originY = '100%';
    }

    const rawLeft =
      window.innerWidth <= 768
        ? rect.left + rect.width / 2 - popoverWidth / 2
        : rect.right - popoverWidth;
    const left = Math.max(
      EDGE,
      Math.min(window.innerWidth - popoverWidth - EDGE, rawLeft)
    );
    const triggerCenterRel = rect.left + rect.width / 2 - left;
    const originX = `${Math.round(
      Math.max(12, Math.min(popoverWidth - 12, triggerCenterRel))
    )}px`;

    popover.dataset.placement = placement;
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
    popover.style.setProperty('--popover-origin-x', originX);
    popover.style.setProperty('--popover-origin-y', originY);
    void popover.offsetHeight;
    popover.style.transition = '';
    popover.style.visibility = '';
  }

  function closeStatusPopover(options = {}) {
    const opts =
      typeof options === 'boolean' ? { restoreFocus: options } : options || {};
    const { restoreFocus = false, immediate = false } = opts;

    const popover = getStatusPopoverEl();
    const triggerToFocus = activeStatusTrigger;

    clearPopoverTimers();

    if (activeStatusTrigger) {
      activeStatusTrigger.classList.remove('is-menu-open');
      activeStatusTrigger.setAttribute('aria-expanded', 'false');
    }

    activeStatusOrderId = null;
    activeStatusTrigger = null;

    const reducedMotion = Boolean(
      window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );

    if (popover) {
      popover.classList.remove('is-open', 'is-updating');
      if (immediate || reducedMotion || popover.hidden) {
        popover.hidden = true;
      } else {
        const finalizeClose = () => {
          if (popoverTransitionCleanup) {
            popoverTransitionCleanup();
            popoverTransitionCleanup = null;
          }
          if (popoverCloseTimer !== null) {
            clearTimeout(popoverCloseTimer);
            popoverCloseTimer = null;
          }
          if (!activeStatusTrigger && !popover.classList.contains('is-open')) {
            popover.hidden = true;
          }
        };
        const onEnd = (e) => {
          if (e.target !== popover || e.propertyName !== 'opacity') {
            return;
          }
          finalizeClose();
        };
        popover.addEventListener('transitionend', onEnd);
        popoverTransitionCleanup = () => {
          popover.removeEventListener('transitionend', onEnd);
        };
        popoverCloseTimer = setTimeout(finalizeClose, 200);
      }
    }

    if (restoreFocus && triggerToFocus && document.body.contains(triggerToFocus)) {
      triggerToFocus.focus({ preventScroll: true });
    }
  }

  function openStatusPopover(triggerEl, options = {}) {
    const popover = getStatusPopoverEl();
    if (!popover || !triggerEl || triggerEl.disabled || isStatusPatchPending) {
      return;
    }

    const { focusMenu = false } = options;
    const orderId = Number(triggerEl.dataset.orderId);
    const currentStatusId = Number(triggerEl.dataset.statusId);

    if (activeStatusTrigger === triggerEl) {
      closeStatusPopover({ restoreFocus: focusMenu });
      return;
    }

    clearPopoverTimers();

    if (activeStatusTrigger) {
      activeStatusTrigger.classList.remove('is-menu-open');
      activeStatusTrigger.setAttribute('aria-expanded', 'false');
    }

    if (!orderId || statuses.length === 0) {
      activeStatusTrigger = null;
      activeStatusOrderId = null;
      popover.hidden = true;
      return;
    }

    activeStatusOrderId = orderId;
    activeStatusTrigger = triggerEl;
    triggerEl.classList.add('is-menu-open');
    triggerEl.setAttribute('aria-expanded', 'true');

    const optionsHtml = statuses
      .map((st) => {
        const statusId = Number(st.StatusID);
        const isCurrent = statusId === currentStatusId;
        return `
          <button
            type="button"
            class="admin-status-option${isCurrent ? ' is-current' : ''}"
            role="option"
            data-status-id="${statusId}"
            aria-selected="${isCurrent ? 'true' : 'false'}"
          >
            <span class="admin-status-dot dot--${statusId}" aria-hidden="true"></span>
            <span class="admin-status-option-label">${escapeHtml(st.StatusName)}</span>
            <svg class="admin-status-check" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M3.5 8.2L6.6 11.3L12.5 5.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        `;
      })
      .join('');

    popover.innerHTML = `
      <div class="admin-status-popover-head" aria-hidden="true">Статус заказа</div>
      ${optionsHtml}
    `;

    positionStatusPopover(triggerEl);

    popoverOpenRaf = requestAnimationFrame(() => {
      popoverOpenRaf = null;
      if (activeStatusTrigger === triggerEl && !popover.hidden) {
        popover.classList.add('is-open');
        const selectedOpt =
          popover.querySelector('.admin-status-option[aria-selected="true"]') ||
          popover.querySelector('.admin-status-option');
        if (selectedOpt) {
          selectedOpt.focus({ preventScroll: true });
        }
      }
    });
  }

  function openDeleteModal(order) {
    closeStatusPopover();

    const modal = document.getElementById('delete-confirm-modal');
    const titleEl = document.getElementById('delete-modal-title');
    const summaryEl = document.getElementById('delete-modal-summary');
    if (!modal || !order) {
      return;
    }

    pendingDeleteOrder = order;
    if (titleEl) {
      titleEl.textContent = `Удалить заказ #${order.OrderID}?`;
    }
    if (summaryEl) {
      summaryEl.textContent = `${order.ClientName} · ${order.ProductTitle} (${formatPrice(order.TotalPrice)})`;
    }

    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');

    const cancelBtn = document.getElementById('delete-cancel-btn');
    if (cancelBtn) {
      setTimeout(() => cancelBtn.focus(), 40);
    }
  }

  function closeDeleteModal() {
    const modal = document.getElementById('delete-confirm-modal');
    if (!modal) {
      return;
    }
    pendingDeleteOrder = null;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    if (!document.querySelector('.auth-modal-backdrop.is-open')) {
      document.body.classList.remove('modal-open');
    }
  }

  async function handleStatusChange(triggerEl, orderId, newStatusId) {
    const prevOrder = allOrders.find((o) => o.OrderID === orderId);
    const prevStatusId = prevOrder
      ? Number(prevOrder.StatusID)
      : Number(triggerEl?.dataset.statusId || 1);
    const prevStatusName =
      prevOrder?.StatusName ||
      statuses.find((s) => s.StatusID === prevStatusId)?.StatusName ||
      '';

    if (!orderId || !newStatusId || newStatusId === prevStatusId) {
      closeStatusPopover({ restoreFocus: true });
      return;
    }

    const targetStatus = statuses.find((s) => s.StatusID === newStatusId);
    if (!targetStatus) {
      closeStatusPopover();
      return;
    }

    const popover = getStatusPopoverEl();
    isStatusPatchPending = true;
    if (popover) {
      popover.classList.add('is-updating');
    }
    if (triggerEl) {
      triggerEl.disabled = true;
      triggerEl.classList.add('is-saving');
    }

    try {
      const response = await window.OutlineAPI.updateOrderStatus(
        orderId,
        newStatusId
      );
      const updatedOrder = response.order || {
        ...prevOrder,
        StatusID: newStatusId,
        StatusName: targetStatus.StatusName,
      };
      const idx = allOrders.findIndex((o) => o.OrderID === orderId);
      if (idx !== -1) {
        allOrders[idx] = updatedOrder;
      }

      closeStatusPopover();

      if (triggerEl && document.body.contains(triggerEl)) {
        applyTriggerStatus(
          triggerEl,
          orderId,
          updatedOrder.StatusID,
          updatedOrder.StatusName
        );
      }

      renderKpis();
      renderStatusTabs(false);
      syncAdminFilterGlass({ animate: false });
      if (activeStatusFilter && String(updatedOrder.StatusID) !== activeStatusFilter) {
        renderOrders();
      } else {
        pulseStatusTriggerUpdated(orderId);
      }

      if (window.OutlineUI) {
        window.OutlineUI.showToast(
          `Статус заказа #${orderId} обновлён.`,
          'success'
        );
      }
    } catch (err) {
      closeStatusPopover();
      if (triggerEl && document.body.contains(triggerEl)) {
        applyTriggerStatus(triggerEl, orderId, prevStatusId, prevStatusName);
      }
      if (window.OutlineUI) {
        window.OutlineUI.showToast(
          err.message || 'Не удалось обновить статус заказа.',
          'error'
        );
      }
    } finally {
      isStatusPatchPending = false;
      if (popover) {
        popover.classList.remove('is-updating');
      }
      if (triggerEl && document.body.contains(triggerEl)) {
        triggerEl.disabled = false;
        triggerEl.classList.remove('is-saving');
      }
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDeleteOrder) {
      return;
    }

    const orderId = pendingDeleteOrder.OrderID;
    const confirmBtn = document.getElementById('delete-confirm-btn');
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Удаление...';
    }

    try {
      await window.OutlineAPI.deleteOrder(orderId);
      allOrders = allOrders.filter((o) => o.OrderID !== orderId);
      closeDeleteModal();
      renderKpis();
      renderStatusTabs(false);
      renderOrders();

      if (window.OutlineUI) {
        window.OutlineUI.showToast(`Заказ #${orderId} удалён.`, 'info');
      }
    } catch (err) {
      if (window.OutlineUI) {
        window.OutlineUI.showToast(
          err.message || 'Не удалось удалить заказ.',
          'error'
        );
      }
    } finally {
      if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.textContent = 'Удалить заказ';
      }
    }
  }

  function toggleComment(commentEl) {
    const expanded = commentEl.classList.toggle('is-expanded');
    commentEl.setAttribute('aria-expanded', String(expanded));
  }

  function bindEvents() {
    const refreshBtn = document.getElementById('admin-refresh-btn');
    const retryBtn = document.getElementById('admin-retry-btn');
    const tabsEl = document.getElementById('admin-status-tabs');
    const searchInput = document.getElementById('admin-search');
    const searchClear = document.getElementById('admin-search-clear');
    const resetFiltersBtn = document.getElementById('admin-reset-filters-btn');
    const ordersContainer = document.getElementById('orders-container');
    const popover = getStatusPopoverEl();
    const deleteModal = document.getElementById('delete-confirm-modal');
    const deleteCloseBtn = document.getElementById('delete-modal-close');
    const deleteCancelBtn = document.getElementById('delete-cancel-btn');
    const deleteConfirmBtn = document.getElementById('delete-confirm-btn');

    if (refreshBtn) {
      refreshBtn.addEventListener('click', handleRefreshClick);
    }
    if (retryBtn) {
      retryBtn.addEventListener('click', loadDashboardData);
    }

    initAdminLiquidFilters();

    if (document.fonts && typeof document.fonts.ready?.then === 'function') {
      document.fonts.ready.then(() => {
        syncAdminFilterGlass({ animate: false });
      });
    }

    if (searchInput) {
      searchInput.addEventListener('input', () => {
        searchQuery = searchInput.value;
        if (searchClear) {
          searchClear.hidden = searchQuery.length === 0;
        }
        renderOrders();
      });
    }

    if (searchClear && searchInput) {
      searchClear.addEventListener('click', () => {
        searchInput.value = '';
        searchQuery = '';
        searchClear.hidden = true;
        renderOrders();
        searchInput.focus();
      });
    }

    if (resetFiltersBtn) {
      resetFiltersBtn.addEventListener('click', () => {
        searchQuery = '';
        if (searchInput) searchInput.value = '';
        if (searchClear) searchClear.hidden = true;
        updateActiveTabState('');
        renderOrders();
      });
    }

    if (ordersContainer) {
      ordersContainer.addEventListener('click', (e) => {
        const statusBtn = e.target.closest('[data-action="open-status-menu"]');
        if (statusBtn) {
          openStatusPopover(statusBtn);
          return;
        }

        const deleteBtn = e.target.closest('[data-action="delete-order"]');
        if (deleteBtn) {
          const orderId = Number(deleteBtn.dataset.orderId);
          const order = allOrders.find((o) => o.OrderID === orderId);
          if (order) {
            openDeleteModal(order);
          }
          return;
        }

        const commentEl = e.target.closest('[data-action="toggle-comment"]');
        if (commentEl) {
          toggleComment(commentEl);
        }
      });

      ordersContainer.addEventListener('keydown', (e) => {
        const commentEl = e.target.closest('[data-action="toggle-comment"]');
        if (commentEl && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          toggleComment(commentEl);
          return;
        }

        const statusBtn = e.target.closest('[data-action="open-status-menu"]');
        if (statusBtn && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          e.preventDefault();
          openStatusPopover(statusBtn, { focusMenu: true });
        }
      });
    }

    if (popover) {
      popover.addEventListener('click', (e) => {
        if (isStatusPatchPending) {
          return;
        }
        const optBtn = e.target.closest('.admin-status-option');
        if (!optBtn) return;

        const newStatusId = Number(optBtn.dataset.statusId);
        const orderId = activeStatusOrderId;
        const triggerEl = activeStatusTrigger;
        const currentStatusId = Number(triggerEl?.dataset.statusId || 0);

        if (!orderId || !newStatusId) {
          closeStatusPopover();
          return;
        }

        if (newStatusId === currentStatusId) {
          closeStatusPopover({ restoreFocus: true });
          return;
        }

        handleStatusChange(triggerEl, orderId, newStatusId);
      });

      popover.addEventListener('keydown', (e) => {
        const options = Array.from(popover.querySelectorAll('.admin-status-option'));
        if (options.length === 0) return;

        const currentIndex = options.indexOf(document.activeElement);

        if (e.key === 'ArrowDown') {
          e.preventDefault();
          const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % options.length : 0;
          options[nextIndex].focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          const prevIndex =
            currentIndex >= 0
              ? (currentIndex - 1 + options.length) % options.length
              : options.length - 1;
          options[prevIndex].focus();
        } else if (e.key === 'Home') {
          e.preventDefault();
          options[0].focus();
        } else if (e.key === 'End') {
          e.preventDefault();
          options[options.length - 1].focus();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closeStatusPopover({ restoreFocus: true });
        } else if (e.key === 'Tab') {
          closeStatusPopover();
        }
      });
    }

    document.addEventListener('click', (e) => {
      if (!popover || (popover.hidden && !activeStatusTrigger)) return;
      if (
        e.target.closest('#admin-status-popover') ||
        e.target.closest('[data-action="open-status-menu"]')
      ) {
        return;
      }
      closeStatusPopover();
    });

    window.addEventListener(
      'scroll',
      (e) => {
        if (!popover || popover.hidden) {
          return;
        }
        if (e.target === popover || (popover && popover.contains(e.target))) {
          return;
        }
        closeStatusPopover();
      },
      { passive: true, capture: true }
    );

    window.addEventListener(
      'resize',
      () => {
        if (popover && !popover.hidden) {
          closeStatusPopover();
        }
        syncAdminFilterGlass({ animate: false });
      },
      { passive: true }
    );

    if (deleteCloseBtn) {
      deleteCloseBtn.addEventListener('click', closeDeleteModal);
    }
    if (deleteCancelBtn) {
      deleteCancelBtn.addEventListener('click', closeDeleteModal);
    }
    if (deleteConfirmBtn) {
      deleteConfirmBtn.addEventListener('click', handleConfirmDelete);
    }
    if (deleteModal) {
      deleteModal.addEventListener('click', (e) => {
        if (e.target === deleteModal) {
          closeDeleteModal();
        }
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (popover && (!popover.hidden || activeStatusTrigger)) {
        closeStatusPopover({ restoreFocus: true });
        return;
      }
      if (deleteModal && deleteModal.classList.contains('is-open')) {
        closeDeleteModal();
      }
    });

    const mql = window.matchMedia(MOBILE_QUERY);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', () => {
        const dashboard = document.getElementById('admin-dashboard');
        if (dashboard && !dashboard.hidden) {
          if (allOrders.length > 0) {
            renderOrders();
          }
          requestAnimationFrame(() => syncAdminFilterGlass({ animate: false }));
        }
      });
    }

    window.addEventListener('outline:auth-changed', syncAuthGate);
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    syncAuthGate();
  });
})();
