'use strict';

(() => {
  const CLOTHING_SIZES = ['XS', 'S', 'M', 'L', 'XL'];

  const PRODUCT_GALLERY_MAP = {
    1: [
      '/images/item-1.jpg',
      '/images/item-1-2.jpg',
      '/images/item-1-3.jpg',
      '/images/item-1-4.jpg',
    ],
    2: [
      '/images/item-2.jpg',
      '/images/item-2-2.jpg',
      '/images/item-2-3.jpg',
      '/images/item-2-4.jpg',
    ],
    3: [
      '/images/item-3.jpg',
      '/images/item-3-2.jpg',
      '/images/item-3-3.jpg',
      '/images/item-3-4.jpg',
    ],
    4: [
      '/images/item-4.jpg',
      '/images/item-4-2.jpg',
      '/images/item-4-3.jpg',
      '/images/item-4-4.jpg',
    ],
    5: [
      '/images/item-5.jpg',
      '/images/item-5-2.jpg',
      '/images/item-5-3.jpg',
      '/images/item-5-4.jpg',
    ],
    6: [
      '/images/item-6.jpg',
      '/images/item-6-2.jpg',
      '/images/item-6-3.jpg',
      '/images/item-6-4.jpg',
    ],
    7: [
      '/images/item-7.jpg',
      '/images/item-7-2.jpg',
      '/images/item-7-3.jpg',
      '/images/item-7-4.jpg',
    ],
    8: [
      '/images/item-8.jpg',
      '/images/item-8-2.jpg',
      '/images/item-8-3.jpg',
      '/images/item-8-4.jpg',
    ],
  };

  function getProductGallery(product) {
    if (!product) {
      return [];
    }
    const mapped = PRODUCT_GALLERY_MAP[Number(product.ProductID)];
    if (Array.isArray(mapped) && mapped.length > 0) {
      return mapped;
    }
    return product.ImageURL ? [product.ImageURL] : [];
  }

  const PRODUCT_DETAILS_META = {
    1: {
      composition: '90% итальянская шерсть, 10% кашемир, подкладка 100% вискоза · Деликатная химчистка',
      fit: 'Свободный силуэт кокон с мягкой линией плеча и шлицей сзади. Комфортно садится поверх пиджака или свитера — берите свой обычный размер (до +5 °C).',
    },
    2: {
      composition: '72% плотный хлопок, 28% нейлон с матовой влагозащитной пропиткой, подкладка вискоза · Деликатная химчистка',
      fit: 'Свободный архитектурный крой с рукавом реглан и отложным воротником. Съёмный пояс регулирует посадку по талии — берите свой обычный размер (до +8 °C).',
    },
    3: {
      composition: '100% матовый нейлон с ветро- и влагозащитной мембраной, лёгкий утеплитель, подкладка вискоза · Бережная стирка 30 °C',
      fit: 'Укороченная объёмная посадка до линии бёдер с воротником-стойкой и кулиской по нижнему краю. Берите свой привычный размер.',
    },
    4: {
      composition: '100% плотный хлопковый футер 480 г/м² · Деликатная стирка при 30 °C без отбеливания',
      fit: 'Свободный оверсайз на молнии со спущенной линией плеча и боковыми прорезными карманами. Для более собранной посадки можно взять на размер меньше.',
    },
    5: {
      composition: '100% длинноволокнистый хлопок джерси 240 г/м² · Стирка при 30 °C',
      fit: 'Ровный свободный крой со спущенным плечом и плотной горловиной, которая держит форму после стирок. Идёт в размер.',
    },
    6: {
      composition: '98% костюмная шерсть, 2% эластан · Деликатная химчистка',
      fit: 'Средняя посадка на талии, глубокие защипы спереди и ровный прямой силуэт от бедра. Идут строго в размер.',
    },
    7: {
      composition: '100% тонкая шерсть мериноса · Ручная стирка в прохладной воде или сухая чистка',
      fit: 'Широкий формат (200 × 40 см), мягкая фактурная вязка в резинку с чистым краем без бахромы — легко драпируется на воротник или носится как палантин.',
    },
    8: {
      composition: '100% натуральная зернистая кожа, плотная хлопковая подкладка, металлическая фурнитура · Сухая чистка, уход кремом для кожи, хранение в пыльнике',
      fit: 'Прямоугольный вытянутый формат с защитными ножками на дне и застёжкой на молнию. Помещает ноутбук до 14 дюймов и документы А4.',
    },
  };

  function getProductMeta(product) {
    if (product && PRODUCT_DETAILS_META[product.ProductID]) {
      return PRODUCT_DETAILS_META[product.ProductID];
    }
    if (isAccessoryProduct(product)) {
      return {
        composition: 'Натуральные материалы · Бережный уход согласно ярлыку',
        fit: 'Универсальный размер для повседневных комплектов.',
      };
    }
    return {
      composition: 'Натуральные и смесовые ткани с предварительной усадкой · Бережный уход',
      fit: 'Свободный крой по стандартной размерной сетке.',
    };
  }

  const filterState = {
    categoryId: '',
    search: '',
    onlyInStock: false,
  };

  const allProductsById = new Map();
  let activeController = null;
  let searchDebounceTimer = null;
  let skeletonTimer = null;
  let cardObserver = null;
  let categoriesLoaded = false;
  let liquidFilterController = null;

  let qvProduct = null;
  let qvSelectedSize = 'M';
  let qvLastTriggerEl = null;
  let quickViewGallery = [];
  let quickViewImageIndex = 0;
  let quickViewRequestToken = 0;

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

  function formatModelCount(count) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    let word = 'моделей';

    if (mod10 === 1 && mod100 !== 11) {
      word = 'модель';
    } else if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
      word = 'модели';
    }

    return `${count} ${word}`;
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
    return product.CategoryID === 3 || product.CategoryName === 'Аксессуары';
  }

  function renderSkeletons(container, count = 8) {
    let html = '';
    for (let i = 0; i < count; i += 1) {
      html += `
        <div class="product-skeleton" aria-hidden="true">
          <div class="skeleton-media"></div>
          <div class="skeleton-body">
            <div class="skeleton-line skeleton-line--title"></div>
            <div class="skeleton-line"></div>
            <div class="skeleton-line skeleton-line--short"></div>
          </div>
        </div>
      `;
    }
    container.innerHTML = html;
  }

  function renderProductCard(product) {
    const safeId = Number(product.ProductID);
    const safeTitle = escapeHtml(product.Title);
    const safeCategory = escapeHtml(product.CategoryName || 'Коллекция');
    const gallery = getProductGallery(product);
    const safeImage = escapeHtml(gallery[0] || product.ImageURL || '');
    const altImageHtml =
      gallery.length > 1
        ? `<img class="product-card-img-alt" src="${escapeHtml(gallery[1])}" alt="" aria-hidden="true" decoding="async" data-fallback-bound="true">`
        : '';
    const toneKey = getToneKey(product);
    const isAvailable = product.InStock === true;

    const stockBadgeHtml = isAvailable
      ? ''
      : '<span class="badge-out-of-stock">Нет в наличии</span>';

    const actionHtml = isAvailable
      ? `<a href="/order.html?productId=${safeId}" class="btn btn-secondary btn-sm product-order-link">Заказать</a>`
      : '<button type="button" class="btn btn-secondary btn-sm" disabled>Нет в наличии</button>';

    return `
      <article class="product-card${isAvailable ? '' : ' is-out-of-stock'}" data-product-id="${safeId}" data-category="${Number(product.CategoryID) || 0}">
        <div class="product-media has-fallback">
          <img class="product-image" src="${safeImage}" alt="${safeTitle}" loading="lazy">
          ${altImageHtml}
          ${stockBadgeHtml}
          <div class="media-fallback studio-surface tone-${toneKey}" aria-hidden="true">
            <span class="studio-mark">OUTLINE</span>
          </div>
          <div class="product-quick-bar">
            <button type="button" class="product-quick-btn" data-quick-view="${safeId}">Быстрый просмотр</button>
          </div>
        </div>
        <div class="product-body">
          <span class="product-category">${safeCategory}</span>
          <h3 class="product-title">
            <button type="button" class="product-title-btn" data-quick-view="${safeId}">${safeTitle}</button>
          </h3>
          <div class="product-footer">
            <span class="product-price">${escapeHtml(formatPrice(product.Price))}</span>
            ${actionHtml}
          </div>
        </div>
      </article>
    `;
  }

  function observeProductCards(grid) {
    if (cardObserver) {
      cardObserver.disconnect();
      cardObserver = null;
    }

    const cards = Array.from(grid.querySelectorAll('.product-card'));
    const prefersReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;

    if (prefersReducedMotion || typeof IntersectionObserver === 'undefined') {
      cards.forEach((card) => card.classList.add('is-visible'));
      return;
    }

    cardObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) {
            return;
          }
          const card = entry.target;
          const idx = Number(card.dataset.revealIndex || 0);
          const delay = Math.min(idx * 30, 210);
          card.style.transitionDelay = `${delay}ms`;
          card.classList.add('is-visible');
          if (cardObserver) {
            cardObserver.unobserve(card);
          }
        });
      },
      { threshold: 0.06, rootMargin: '0px 0px -20px 0px' }
    );

    cards.forEach((card, index) => {
      card.dataset.revealIndex = String(index);
      cardObserver.observe(card);
    });
  }

  function selectCategory(categoryId, options = {}) {
    const { animate = true, fromDrag = false } = options;
    const nextCategoryId = categoryId || '';
    const tabsContainer =
      document.getElementById('category-tabs') ||
      document.querySelector('.catalog-filters');

    if (filterState.categoryId === nextCategoryId) {
      if (fromDrag && liquidFilterController && tabsContainer) {
        const activeBtn = tabsContainer.querySelector('.filter-btn.is-active');
        if (activeBtn) {
          liquidFilterController.settleToButton(activeBtn);
        }
      }
      return;
    }

    filterState.categoryId = nextCategoryId;
    updateCategoryTabsUI(animate, { fromDrag });
    loadProducts();
  }

  function initLiquidFilterTrack() {
    const track =
      document.getElementById('category-tabs') ||
      document.querySelector('.catalog-filters');
    if (!track) {
      return null;
    }

    if (liquidFilterController) {
      liquidFilterController.ensureLayers();
      liquidFilterController.snapToActive();
      return liquidFilterController;
    }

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
      Array.from(track.querySelectorAll('.category-tab, .filter-btn'));

    function ensureLayers() {
      track.classList.add('catalog-filters');
      const oldIndicator = track.querySelector('#category-tabs-indicator');
      if (oldIndicator) {
        oldIndicator.remove();
      }

      getButtons().forEach((btn) => {
        btn.classList.add('filter-btn');
      });

      let bgEl = track.querySelector('.filter-glass-bg');
      if (!bgEl) {
        bgEl = document.createElement('span');
        bgEl.className = 'filter-glass-bg';
        bgEl.setAttribute('aria-hidden', 'true');
        track.insertBefore(bgEl, track.firstChild);
      }

      let lensEl = track.querySelector('.filter-glass-lens');
      if (!lensEl) {
        lensEl = document.createElement('span');
        lensEl.className = 'filter-glass-lens';
        lensEl.setAttribute('aria-hidden', 'true');
        track.appendChild(lensEl);
      }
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
        track.querySelector('.filter-btn.is-active') ||
        track.querySelector('.category-tab.is-active') ||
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
      if (!activeBtn) {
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
      const aBloom = 300 * (targetBloom - state.bloom) - bloomDamping * state.vBloom;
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
        state.x = state.targetX;
        state.w = state.targetW;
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
      if (!btn) {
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
      if (!btn) {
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
        const dropBtn =
          findButtonAtCenter(dropCenter) || getActiveButton();

        state.suppressNextClick = true;
        setTimeout(() => {
          state.suppressNextClick = false;
        }, 50);

        if (dropBtn) {
          selectCategory(dropBtn.dataset.categoryId || '', {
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
      const pressedBtn = e.target.closest('.category-tab, .filter-btn');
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
          // Ignore if element cannot capture this pointer type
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
      const tab = e.target.closest('.category-tab, .filter-btn');
      if (!tab || !track.contains(tab)) {
        return;
      }
      selectCategory(tab.dataset.categoryId || '', { animate: true });
    });

    track.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') {
        return;
      }
      const current = e.target.closest('.category-tab, .filter-btn');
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
      selectCategory(nextBtn.dataset.categoryId || '', { animate: true });
    });

    if (typeof ResizeObserver !== 'undefined') {
      const resizeObserver = new ResizeObserver(() => {
        if (!state.isDragging && !state.isPointerDown && state.rafId === null) {
          snapToActive();
        }
      });
      resizeObserver.observe(track);
    }

    window.addEventListener('resize', () => {
      if (!state.isDragging && !state.isPointerDown && state.rafId === null) {
        snapToActive();
      }
    });

    ensureLayers();
    snapToActive();

    liquidFilterController = {
      ensureLayers,
      snapToActive,
      jumpToButton,
      settleToButton,
    };
    return liquidFilterController;
  }

  function updateCategoryTabsUI(animate = true, options = {}) {
    const tabsContainer =
      document.getElementById('category-tabs') ||
      document.querySelector('.catalog-filters');
    if (!tabsContainer) {
      return;
    }
    const { fromDrag = false } = options;
    let activeBtn = null;
    tabsContainer.querySelectorAll('.category-tab, .filter-btn').forEach((btn) => {
      const isActive = (btn.dataset.categoryId || '') === filterState.categoryId;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
      if (isActive) {
        activeBtn = btn;
      }
    });

    const controller = liquidFilterController || initLiquidFilterTrack();
    if (!controller) {
      return;
    }
    if (!animate) {
      controller.snapToActive();
    } else if (activeBtn) {
      controller.jumpToButton(activeBtn, { animate: true, fromDrag });
    }
  }

  async function loadCategories() {
    const tabsContainer =
      document.getElementById('category-tabs') ||
      document.querySelector('.catalog-filters');
    if (!tabsContainer) {
      return;
    }

    try {
      const categories = await window.OutlineAPI.getCategories();
      const dynamicHtml = categories
        .map(
          (cat) => `
            <button
              type="button"
              class="category-tab filter-btn"
              role="tab"
              aria-selected="false"
              data-category-id="${Number(cat.CategoryID)}"
            >${escapeHtml(cat.CategoryName)}</button>
          `
        )
        .join('');

      tabsContainer.innerHTML = `
        <span class="filter-glass-bg" aria-hidden="true"></span>
        <button type="button" class="category-tab filter-btn is-active" role="tab" aria-selected="true" data-category-id="">Все</button>
        ${dynamicHtml}
        <span class="filter-glass-lens" aria-hidden="true"></span>
      `;
      categoriesLoaded = true;
      updateCategoryTabsUI(false);
    } catch (err) {
      categoriesLoaded = false;
      updateCategoryTabsUI(false);
    }
  }

  async function loadProducts() {
    const grid = document.getElementById('products-grid');
    const counter = document.getElementById('catalog-counter');
    const emptyState = document.getElementById('catalog-empty');
    const errorState = document.getElementById('catalog-error');
    const errorText = document.getElementById('catalog-error-text');

    if (!grid) {
      return;
    }

    if (activeController) {
      activeController.abort();
    }
    activeController = new AbortController();
    const { signal } = activeController;

    clearTimeout(skeletonTimer);
    emptyState.hidden = true;
    errorState.hidden = true;

    const hasExistingCards = grid.querySelector('.product-card') !== null;
    if (hasExistingCards) {
      grid.classList.add('is-updating');
      skeletonTimer = setTimeout(() => {
        if (!signal.aborted) {
          renderSkeletons(grid, 8);
        }
      }, 180);
    } else {
      skeletonTimer = setTimeout(() => {
        if (!signal.aborted) {
          renderSkeletons(grid, 8);
        }
      }, 120);
    }

    try {
      const isUnfiltered =
        !filterState.categoryId &&
        !filterState.search &&
        !filterState.onlyInStock;

      const products = await window.OutlineAPI.getProducts(
        {
          categoryId: filterState.categoryId ? Number(filterState.categoryId) : undefined,
          search: filterState.search,
          onlyInStock: filterState.onlyInStock,
        },
        signal
      );

      if (signal.aborted) {
        return;
      }

      clearTimeout(skeletonTimer);
      grid.classList.remove('is-updating');

      if (isUnfiltered && Array.isArray(products)) {
        allProductsById.clear();
        products.forEach((p) => {
          allProductsById.set(p.ProductID, p);
        });
      }

      if (counter) {
        counter.textContent = formatModelCount(products.length);
      }

      if (products.length === 0) {
        grid.innerHTML = '';
        emptyState.hidden = false;
        return;
      }

      grid.innerHTML = products.map(renderProductCard).join('');
      if (window.OutlineUI) {
        window.OutlineUI.attachImageFallbacks(grid);
      }
      bindProductAltImages(grid);
      observeProductCards(grid);
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return;
      }
      clearTimeout(skeletonTimer);
      grid.classList.remove('is-updating');
      grid.innerHTML = '';
      if (counter) {
        counter.textContent = '';
      }
      if (errorText) {
        errorText.textContent = err.message || 'Не удалось загрузить каталог товаров.';
      }
      errorState.hidden = false;
    }
  }

  function bindProductAltImages(root) {
    if (!root) {
      return;
    }
    root.querySelectorAll('.product-card-img-alt').forEach((img) => {
      if (img.dataset.altBound === 'true') {
        return;
      }
      img.dataset.altBound = 'true';

      const markReady = () => {
        if (img.complete && img.naturalWidth > 0) {
          img.classList.add('is-ready');
        }
      };
      img.addEventListener('load', markReady);
      img.addEventListener('error', () => {
        img.classList.remove('is-ready');
      });
      if (img.complete && img.naturalWidth > 0) {
        markReady();
      }
    });
  }

  /* ========================================================================
     Quick View Drawer
     ======================================================================== */
  function buildQuickViewOrderHref(productId, size) {
    return `/order.html?productId=${Number(productId)}&size=${encodeURIComponent(size)}`;
  }

  function renderQuickViewSizes(product) {
    const sizesContainer = document.getElementById('quick-view-sizes');
    const sizeHint = document.getElementById('quick-view-size-hint');
    const sizeNote = document.getElementById('quick-view-size-note');
    if (!sizesContainer) {
      return;
    }

    const accessory = isAccessoryProduct(product);
    const list = accessory ? ['One Size'] : CLOTHING_SIZES;
    qvSelectedSize = accessory ? 'One Size' : 'M';

    if (sizeHint) {
      sizeHint.hidden = !accessory;
    }
    if (sizeNote) {
      sizeNote.hidden = accessory;
    }

    clearQvSizeTimers();

    sizesContainer.innerHTML = list
      .map((size) => {
        const isSelected = size === qvSelectedSize;
        return `
          <button
            type="button"
            class="qv-size-chip${isSelected ? ' is-selected' : ''}"
            data-qv-size="${escapeHtml(size)}"
            aria-checked="${isSelected ? 'true' : 'false'}"
            role="radio"
            ${product.InStock ? '' : 'disabled'}
          >${escapeHtml(size)}</button>
        `;
      })
      .join('');
  }

  function renderQuickViewFooter(product) {
    const footer = document.getElementById('quick-view-footer');
    if (!footer) {
      return;
    }

    if (product.InStock) {
      const href = buildQuickViewOrderHref(product.ProductID, qvSelectedSize);
      footer.innerHTML = `
        <a
          id="quick-view-order-btn"
          class="btn btn-primary btn-lg qv-order-btn"
          href="${escapeHtml(href)}"
        >Оформить самовывоз — ${escapeHtml(formatPrice(product.Price))}</a>
      `;
    } else {
      footer.innerHTML = `
        <button type="button" class="btn btn-secondary btn-lg qv-order-btn" disabled>
          Временно нет в наличии
        </button>
      `;
    }
  }

  function updateQuickViewGalleryUI(index) {
    const counterEl = document.getElementById('quick-view-gallery-counter');
    const thumbsEl = document.getElementById('quick-view-thumbs');
    const total = quickViewGallery.length;

    if (counterEl && total > 1) {
      counterEl.textContent = `${index + 1} / ${total}`;
    }

    if (thumbsEl) {
      thumbsEl.querySelectorAll('.qv-thumb').forEach((btn, idx) => {
        const isActive = idx === index;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
        if (isActive && thumbsEl.scrollWidth > thumbsEl.clientWidth) {
          btn.scrollIntoView({
            behavior: 'smooth',
            block: 'nearest',
            inline: 'nearest',
          });
        }
      });
    }
  }

  function setQuickViewPhoto(nextIndex) {
    const mediaEl = document.getElementById('quick-view-media');
    const imgEl = document.getElementById('quick-view-img');
    if (!mediaEl || !imgEl || quickViewGallery.length <= 1) {
      return;
    }

    const total = quickViewGallery.length;
    const normalizedIndex = ((Number(nextIndex) % total) + total) % total;
    if (normalizedIndex === quickViewImageIndex) {
      return;
    }

    quickViewImageIndex = normalizedIndex;
    updateQuickViewGalleryUI(normalizedIndex);

    const token = ++quickViewRequestToken;
    const targetSrc = quickViewGallery[normalizedIndex];
    const prefersReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;

    const loader = new Image();
    let committed = false;

    const commitSwap = () => {
      if (committed || token !== quickViewRequestToken) {
        return;
      }
      committed = true;

      if (prefersReducedMotion) {
        imgEl.classList.remove('is-fading');
        imgEl.src = targetSrc;
        mediaEl.classList.add('is-loaded');
        mediaEl.classList.remove('is-fallback');
        return;
      }

      imgEl.classList.add('is-fading');
      setTimeout(() => {
        if (token !== quickViewRequestToken) {
          return;
        }
        imgEl.src = targetSrc;
        mediaEl.classList.add('is-loaded');
        mediaEl.classList.remove('is-fallback');
        requestAnimationFrame(() => {
          if (token === quickViewRequestToken) {
            imgEl.classList.remove('is-fading');
          }
        });
      }, 130);
    };

    loader.onload = () => {
      if (loader.naturalWidth > 0) {
        commitSwap();
      }
    };
    loader.onerror = () => {
      if (token === quickViewRequestToken) {
        imgEl.classList.remove('is-fading');
      }
    };
    loader.src = targetSrc;
    if (loader.complete && loader.naturalWidth > 0) {
      commitSwap();
    }
  }

  function renderQuickViewGallery(product) {
    const mediaEl = document.getElementById('quick-view-media');
    const imgEl = document.getElementById('quick-view-img');
    const fallbackEl = document.getElementById('quick-view-fallback');
    const prevBtn = document.getElementById('quick-view-prev');
    const nextBtn = document.getElementById('quick-view-next');
    const counterEl = document.getElementById('quick-view-gallery-counter');
    const thumbsEl = document.getElementById('quick-view-thumbs');
    if (!mediaEl || !imgEl) {
      return;
    }

    const toneKey = getToneKey(product);
    const token = ++quickViewRequestToken;
    quickViewGallery = getProductGallery(product);
    quickViewImageIndex = 0;

    if (fallbackEl) {
      fallbackEl.className = `media-fallback studio-surface tone-${toneKey}`;
    }

    mediaEl.classList.remove('is-loaded', 'is-fallback');
    imgEl.classList.remove('is-fading');
    imgEl.alt = product.Title || '';

    const firstSrc = quickViewGallery[0] || '';
    if (firstSrc) {
      const loader = new Image();
      let settled = false;

      const applyLoaded = () => {
        if (settled || token !== quickViewRequestToken) {
          return;
        }
        settled = true;
        imgEl.src = firstSrc;
        mediaEl.classList.add('is-loaded');
        mediaEl.classList.remove('is-fallback');
      };

      const applyFallback = () => {
        if (settled || token !== quickViewRequestToken) {
          return;
        }
        settled = true;
        imgEl.removeAttribute('src');
        mediaEl.classList.remove('is-loaded');
        mediaEl.classList.add('is-fallback');
      };

      loader.onload = () => {
        if (loader.naturalWidth > 0) {
          applyLoaded();
        } else {
          applyFallback();
        }
      };
      loader.onerror = applyFallback;
      loader.src = firstSrc;
      if (loader.complete) {
        if (loader.naturalWidth > 0) {
          applyLoaded();
        } else {
          applyFallback();
        }
      }
    } else {
      imgEl.removeAttribute('src');
      mediaEl.classList.add('is-fallback');
    }

    const hasGallery = quickViewGallery.length > 1;
    if (prevBtn) prevBtn.hidden = !hasGallery;
    if (nextBtn) nextBtn.hidden = !hasGallery;
    if (counterEl) {
      counterEl.hidden = !hasGallery;
      counterEl.textContent = hasGallery ? `1 / ${quickViewGallery.length}` : '';
    }

    if (thumbsEl) {
      thumbsEl.hidden = !hasGallery;
      if (hasGallery) {
        thumbsEl.innerHTML = quickViewGallery
          .map(
            (src, idx) => `
              <button
                type="button"
                class="qv-thumb${idx === 0 ? ' is-active' : ''}"
                role="tab"
                aria-selected="${idx === 0 ? 'true' : 'false'}"
                aria-label="Ракурс ${idx + 1} из ${quickViewGallery.length}"
                data-qv-thumb-index="${idx}"
              >
                <img src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async">
              </button>
            `
          )
          .join('');
      } else {
        thumbsEl.innerHTML = '';
      }
    }
  }

  function populateQuickView(product) {
    qvProduct = product;
    const meta = getProductMeta(product);

    const headerCatEl = document.getElementById('quick-view-header-category');
    const stockEl = document.getElementById('quick-view-stock');
    const titleEl = document.getElementById('quick-view-title');
    const priceEl = document.getElementById('quick-view-price');
    const descEl = document.getElementById('quick-view-desc');
    const compEl = document.getElementById('quick-view-composition');
    const fitLabelEl = document.getElementById('quick-view-fit-label');
    const fitEl = document.getElementById('quick-view-fit');
    const prepEl = document.getElementById('quick-view-prep-text');
    const payEl = document.getElementById('quick-view-payment-text');

    if (headerCatEl) {
      headerCatEl.textContent = product.CategoryName || 'Коллекция';
    }

    renderQuickViewGallery(product);

    if (stockEl) {
      stockEl.textContent = product.InStock
        ? 'В наличии в шоуруме'
        : 'Временно нет в наличии';
      stockEl.className = `qv-stock-badge ${product.InStock ? 'is-available' : 'is-out'}`;
    }
    if (titleEl) {
      titleEl.textContent = product.Title;
    }
    if (priceEl) {
      priceEl.textContent = formatPrice(product.Price);
    }
    if (descEl) {
      descEl.textContent = product.Description || '';
    }
    if (compEl) {
      compEl.textContent = meta.composition;
    }
    const accessory = isAccessoryProduct(product);
    if (fitLabelEl) {
      fitLabelEl.textContent = accessory ? 'Формат и детали' : 'Посадка';
    }
    if (fitEl) {
      fitEl.textContent = meta.fit;
    }
    if (prepEl) {
      prepEl.textContent = accessory
        ? 'Отложим, проверим и бережно подготовим изделие к вашему приезду. Оплата только после осмотра.'
        : 'Отложим и отпарим вещь к вашему приезду. Оплата только после примерки.';
    }
    if (payEl) {
      payEl.textContent = accessory
        ? 'Только после осмотра, без предоплаты'
        : 'Только после примерки, без предоплаты';
    }

    renderQuickViewSizes(product);
    renderQuickViewFooter(product);
  }

  async function openQuickView(productId, triggerEl = null) {
    const backdrop = document.getElementById('quick-view-backdrop');
    const drawer = document.getElementById('quick-view-drawer');
    const closeBtn = document.getElementById('quick-view-close');
    if (!backdrop || !drawer) {
      return;
    }

    const numericId = Number(productId);
    let product = allProductsById.get(numericId);

    if (!product) {
      try {
        const allProducts = await window.OutlineAPI.getProducts();
        if (Array.isArray(allProducts)) {
          allProducts.forEach((p) => allProductsById.set(p.ProductID, p));
          product = allProductsById.get(numericId);
        }
      } catch (err) {
        if (window.OutlineUI) {
          window.OutlineUI.showToast(
            err.message || 'Не удалось загрузить данные модели.',
            'error'
          );
        }
        return;
      }
    }

    if (!product) {
      return;
    }

    qvLastTriggerEl = triggerEl || document.activeElement;
    populateQuickView(product);

    backdrop.classList.add('is-open');
    backdrop.setAttribute('aria-hidden', 'false');
    drawer.classList.add('is-open');
    document.body.classList.add('modal-open');

    if (closeBtn) {
      setTimeout(() => closeBtn.focus(), 50);
    }
  }

  const qvPressTimers = new WeakMap();
  const qvPressStartTimes = new WeakMap();
  const qvTapTimers = new WeakMap();
  let activeQvChip = null;

  function clearQvSizeTimers() {
    activeQvChip = null;
    const sizesContainer = document.getElementById('quick-view-sizes');
    if (!sizesContainer) {
      return;
    }
    sizesContainer.querySelectorAll('.qv-size-chip').forEach((chip) => {
      const pTimer = qvPressTimers.get(chip);
      if (pTimer) {
        clearTimeout(pTimer);
        qvPressTimers.delete(chip);
      }
      const tTimer = qvTapTimers.get(chip);
      if (tTimer) {
        clearTimeout(tTimer);
        qvTapTimers.delete(chip);
      }
      chip.classList.remove('is-pressed', 'is-tapped');
    });
  }

  function startQvChipPress(chip) {
    if (!chip || chip.disabled) {
      return;
    }
    const prevTimer = qvPressTimers.get(chip);
    if (prevTimer) {
      clearTimeout(prevTimer);
      qvPressTimers.delete(chip);
    }
    qvPressStartTimes.set(chip, performance.now());
    chip.classList.add('is-pressed');
  }

  function releaseQvChipPress(chip) {
    if (!chip || !chip.classList.contains('is-pressed')) {
      return;
    }
    const started = qvPressStartTimes.get(chip) || 0;
    const elapsed = performance.now() - started;
    const remaining = Math.max(0, 95 - elapsed);

    const prevTimer = qvPressTimers.get(chip);
    if (prevTimer) {
      clearTimeout(prevTimer);
    }

    if (remaining <= 4) {
      chip.classList.remove('is-pressed');
      qvPressTimers.delete(chip);
      return;
    }

    const timerId = setTimeout(() => {
      chip.classList.remove('is-pressed');
      qvPressTimers.delete(chip);
    }, remaining);
    qvPressTimers.set(chip, timerId);
  }

  function triggerQvChipHalo(chip) {
    if (!chip || chip.disabled) {
      return;
    }
    const prefersReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    if (prefersReducedMotion) {
      return;
    }

    const prevTimer = qvTapTimers.get(chip);
    if (prevTimer) {
      clearTimeout(prevTimer);
      qvTapTimers.delete(chip);
    }

    if (chip.classList.contains('is-tapped')) {
      chip.classList.remove('is-tapped');
      void chip.offsetWidth;
    }

    chip.classList.add('is-tapped');
    const timerId = setTimeout(() => {
      chip.classList.remove('is-tapped');
      qvTapTimers.delete(chip);
    }, 460);
    qvTapTimers.set(chip, timerId);
  }

  function closeQuickView() {
    const backdrop = document.getElementById('quick-view-backdrop');
    const drawer = document.getElementById('quick-view-drawer');
    if (!backdrop || !drawer || !drawer.classList.contains('is-open')) {
      return;
    }

    quickViewRequestToken += 1;
    clearQvSizeTimers();
    backdrop.classList.remove('is-open');
    backdrop.setAttribute('aria-hidden', 'true');
    drawer.classList.remove('is-open');

    if (!document.querySelector('.auth-modal-backdrop.is-open')) {
      document.body.classList.remove('modal-open');
    }

    if (qvLastTriggerEl && typeof qvLastTriggerEl.focus === 'function') {
      qvLastTriggerEl.focus();
    }
    qvLastTriggerEl = null;
  }

  function initQuickView() {
    const backdrop = document.getElementById('quick-view-backdrop');
    const closeBtn = document.getElementById('quick-view-close');
    const sizesContainer = document.getElementById('quick-view-sizes');
    const heroLookBtn = document.getElementById('hero-look-trigger');
    const prevPhotoBtn = document.getElementById('quick-view-prev');
    const nextPhotoBtn = document.getElementById('quick-view-next');
    const thumbsContainer = document.getElementById('quick-view-thumbs');

    if (prevPhotoBtn) {
      prevPhotoBtn.addEventListener('click', () => {
        setQuickViewPhoto(quickViewImageIndex - 1);
      });
    }

    if (nextPhotoBtn) {
      nextPhotoBtn.addEventListener('click', () => {
        setQuickViewPhoto(quickViewImageIndex + 1);
      });
    }

    if (thumbsContainer) {
      thumbsContainer.addEventListener('click', (e) => {
        const thumb = e.target.closest('.qv-thumb[data-qv-thumb-index]');
        if (!thumb) {
          return;
        }
        setQuickViewPhoto(Number(thumb.dataset.qvThumbIndex));
      });
    }

    if (heroLookBtn) {
      heroLookBtn.addEventListener('click', () => {
        openQuickView(heroLookBtn.dataset.productId || 1, heroLookBtn);
      });
    }

    document.addEventListener('click', (e) => {
      const qvTrigger = e.target.closest('[data-quick-view]');
      if (qvTrigger) {
        openQuickView(qvTrigger.dataset.quickView, qvTrigger);
        return;
      }

      const mediaBox = e.target.closest('.product-media');
      if (mediaBox && !e.target.closest('button, a')) {
        const card = mediaBox.closest('.product-card[data-product-id]');
        if (card) {
          openQuickView(card.dataset.productId, mediaBox);
        }
      }
    });

    if (sizesContainer) {
      sizesContainer.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') {
          return;
        }
        const chip = e.target.closest('.qv-size-chip');
        if (!chip || chip.disabled) {
          return;
        }
        if (activeQvChip && activeQvChip !== chip) {
          releaseQvChipPress(activeQvChip);
        }
        activeQvChip = chip;
        startQvChipPress(chip);
      });

      const releaseActiveQvChip = () => {
        if (activeQvChip) {
          releaseQvChipPress(activeQvChip);
          activeQvChip = null;
        }
      };

      window.addEventListener('pointerup', releaseActiveQvChip);
      window.addEventListener('pointercancel', releaseActiveQvChip);

      sizesContainer.addEventListener('pointerout', (e) => {
        if (
          activeQvChip &&
          e.target === activeQvChip &&
          !activeQvChip.contains(e.relatedTarget)
        ) {
          releaseQvChipPress(activeQvChip);
          activeQvChip = null;
        }
      });

      sizesContainer.addEventListener('keydown', (e) => {
        if (e.repeat || (e.key !== 'Enter' && e.key !== ' ')) {
          return;
        }
        const chip = e.target.closest('.qv-size-chip');
        if (!chip || chip.disabled) {
          return;
        }
        startQvChipPress(chip);
        releaseQvChipPress(chip);
      });

      sizesContainer.addEventListener('click', (e) => {
        const chip = e.target.closest('.qv-size-chip');
        if (!chip || chip.disabled || !qvProduct) {
          return;
        }
        triggerQvChipHalo(chip);
        qvSelectedSize = chip.dataset.qvSize || 'M';
        sizesContainer.querySelectorAll('.qv-size-chip').forEach((btn) => {
          const isSelected = btn.dataset.qvSize === qvSelectedSize;
          btn.classList.toggle('is-selected', isSelected);
          btn.setAttribute('aria-checked', String(isSelected));
        });

        const orderBtn = document.getElementById('quick-view-order-btn');
        if (orderBtn) {
          orderBtn.href = buildQuickViewOrderHref(
            qvProduct.ProductID,
            qvSelectedSize
          );
        }
      });
    }

    if (closeBtn) {
      closeBtn.addEventListener('click', closeQuickView);
    }

    if (backdrop) {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) {
          closeQuickView();
        }
      });
    }

    document.addEventListener('keydown', (e) => {
      const drawer = document.getElementById('quick-view-drawer');
      if (!drawer || !drawer.classList.contains('is-open')) {
        return;
      }

      if (e.key === 'Escape') {
        closeQuickView();
        return;
      }

      if (
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
        quickViewGallery.length > 1
      ) {
        const tag = (e.target && e.target.tagName) || '';
        const isEditable =
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          Boolean(e.target && e.target.isContentEditable);
        if (!isEditable) {
          e.preventDefault();
          setQuickViewPhoto(
            e.key === 'ArrowRight'
              ? quickViewImageIndex + 1
              : quickViewImageIndex - 1
          );
        }
      }
    });

    window.addEventListener('outline:auth-modal-opened', closeQuickView);
  }

  /* ========================================================================
     Фильтры и панель управления каталогом
     ======================================================================== */
  function initCatalogControls() {
    const searchInput = document.getElementById('catalog-search');
    const searchClearBtn = document.getElementById('search-clear-btn');
    const inStockToggle = document.getElementById('in-stock-toggle');
    const resetBtn = document.getElementById('reset-filters-btn');
    const retryBtn = document.getElementById('retry-catalog-btn');

    initLiquidFilterTrack();

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (liquidFilterController) {
          liquidFilterController.snapToActive();
        }
      });
    }

    if (searchInput && searchClearBtn) {
      searchInput.addEventListener('input', () => {
        const value = searchInput.value;
        searchClearBtn.hidden = value.trim().length === 0;

        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(() => {
          filterState.search = value.trim();
          loadProducts();
        }, 220);
      });

      searchClearBtn.addEventListener('click', () => {
        clearTimeout(searchDebounceTimer);
        searchInput.value = '';
        searchClearBtn.hidden = true;
        filterState.search = '';
        loadProducts();
        searchInput.focus();
      });
    }

    if (inStockToggle) {
      inStockToggle.addEventListener('change', () => {
        filterState.onlyInStock = inStockToggle.checked;
        loadProducts();
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        clearTimeout(searchDebounceTimer);
        filterState.categoryId = '';
        filterState.search = '';
        filterState.onlyInStock = false;

        if (searchInput) {
          searchInput.value = '';
        }
        if (searchClearBtn) {
          searchClearBtn.hidden = true;
        }
        if (inStockToggle) {
          inStockToggle.checked = false;
        }
        updateCategoryTabsUI(true);
        loadProducts();
      });
    }

    if (retryBtn) {
      retryBtn.addEventListener('click', async () => {
        if (!categoriesLoaded) {
          await loadCategories();
        }
        await loadProducts();
      });
    }

    updateCategoryTabsUI(false);
  }

  /* ========================================================================
     Пиксельно-сцеплённый обсидиановый Sticky-скроллителлинг + Hero-параллакс
     ======================================================================== */
  function initScrollChoreography() {
    const heroSection = document.querySelector('.hero');
    const heroFrame = document.getElementById('hero-editorial-frame');
    const storySection = document.getElementById('philosophy');
    const storyCounter = document.getElementById('story-counter');

    const steps = storySection
      ? Array.from(storySection.querySelectorAll('.story-step[data-story-step]'))
      : [];
    const scenes = storySection
      ? Array.from(storySection.querySelectorAll('.story-scene[data-story-scene]'))
      : [];
    const progressBar = storySection
      ? storySection.querySelector('.story-progress')
      : null;

    const prefersReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;

    function setActiveStepVisuals(activeIndex) {
      const safeIndex = Math.max(0, Math.min(activeIndex, steps.length - 1));
      steps.forEach((step, idx) => {
        step.classList.toggle('is-active', idx === safeIndex);
      });
      scenes.forEach((scene, idx) => {
        scene.classList.toggle('is-active', idx === safeIndex);
      });
      if (storyCounter && steps.length > 0) {
        storyCounter.textContent = `${safeIndex + 1} из ${steps.length}`;
      }
    }

    function updateHeroParallax() {
      if (!heroSection || !heroFrame) {
        return;
      }
      if (prefersReducedMotion || window.innerWidth < 960) {
        heroFrame.style.setProperty('--hero-y', '0px');
        heroFrame.style.setProperty('--hero-scale', '1');
        return;
      }

      const rect = heroSection.getBoundingClientRect();
      const heroHeight = Math.max(rect.height, 1);
      const progress = Math.max(0, Math.min(1, -rect.top / heroHeight));
      const translateY = progress * 26;
      const scale = 1 + progress * 0.055;

      heroFrame.style.setProperty('--hero-y', `${translateY.toFixed(2)}px`);
      heroFrame.style.setProperty('--hero-scale', scale.toFixed(4));
    }

    function updateStoryScroll() {
      if (steps.length === 0) {
        return;
      }

      if (window.innerWidth < 960) {
        return;
      }

      const vh = window.innerHeight || 1;
      const startY = vh * 0.92;
      const endY = vh * 0.54;
      const centers = steps.map((step) => {
        const rect = step.getBoundingClientRect();
        return rect.top + rect.height / 2;
      });

      const firstCenter = centers[0];
      const lastCenter = centers[centers.length - 1];
      const lineProgress = Math.max(
        0,
        Math.min(1, (vh * 0.5 - firstCenter) / Math.max(lastCenter - firstCenter, 1))
      );

      if (progressBar) {
        progressBar.style.transform = `scaleY(${(0.06 + lineProgress * 0.94).toFixed(4)})`;
      }

      let activeIndex = 0;
      for (let k = 0; k < steps.length; k += 1) {
        if (k === 0) {
          activeIndex = 0;
          continue;
        }
        if (prefersReducedMotion) {
          const isReached = centers[k] <= vh * 0.62;
          if (isReached) {
            activeIndex = k;
          }
          if (scenes[k]) {
            const val = isReached ? '1' : '0';
            scenes[k].style.setProperty('--reveal', val);
            scenes[k].style.setProperty('--caption-reveal', val);
          }
        } else {
          const raw = (startY - centers[k]) / Math.max(startY - endY, 1);
          const reveal = Math.max(0, Math.min(1, raw));
          const captionReveal = Math.max(0, Math.min(1, (reveal - 0.38) / 0.24));
          if (reveal >= 0.45) {
            activeIndex = k;
          }
          if (scenes[k]) {
            scenes[k].style.setProperty('--reveal', reveal.toFixed(4));
            scenes[k].style.setProperty('--caption-reveal', captionReveal.toFixed(4));
          }
        }
      }

      setActiveStepVisuals(activeIndex);
    }

    let rafPending = false;
    function scheduleFrame() {
      if (rafPending) {
        return;
      }
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        updateHeroParallax();
        updateStoryScroll();
      });
    }

    steps.forEach((step) => {
      const scrollToStep = () => {
        step.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block: 'center',
        });
      };

      step.addEventListener('click', scrollToStep);
      step.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          scrollToStep();
        }
      });
    });

    window.addEventListener('scroll', scheduleFrame, { passive: true });
    window.addEventListener('resize', scheduleFrame, { passive: true });
    updateHeroParallax();
    updateStoryScroll();
  }

  function initHeroArrowMicroInteractions() {
    const prefersReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    if (prefersReducedMotion) {
      return;
    }

    const targets = document.querySelectorAll('.hero-cta-primary, #hero-look-trigger');
    targets.forEach((el) => {
      const cloneArrow = el.querySelector('.cta-arrow--clone');
      if (!cloneArrow) {
        return;
      }

      let fallbackTimer = null;

      const finish = () => {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
        el.classList.remove('is-arrow-animating');
      };

      const trigger = () => {
        if (el.classList.contains('is-arrow-animating')) {
          return;
        }
        el.classList.add('is-arrow-animating');
        clearTimeout(fallbackTimer);
        fallbackTimer = setTimeout(finish, 820);
      };

      cloneArrow.addEventListener('animationend', finish);
      el.addEventListener('mouseenter', trigger);
      el.addEventListener('focusin', trigger);
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    initScrollChoreography();
    initHeroArrowMicroInteractions();
    initQuickView();
    initCatalogControls();
    await loadCategories();
    await loadProducts();
  });
})();
