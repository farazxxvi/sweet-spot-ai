(function () {
  'use strict';

  const WRAP_ID = 'ss-filter-wrap';
  const BTN_ID = 'ss-filter-toggle';
  const POPOVER_ID = 'ss-filter-popover';
  const EMPTY_ID = 'ss-filter-empty';

  const DIST_SORTS = new Set(['dist-asc', 'dist-desc', 'value-best', 'value-high']);

  let currentSort = 'default';
  let currentFilter = 'all';
  let observer = null;
  let timer = null;

  function parsePriceRange(card) {
    const target =
      card.querySelector(':scope > .ss-chain-toggle .ss-chain-summary') ||
      card.querySelector(':scope > .nearby-price .ss-price-summary') ||
      card.querySelector(':scope > .nearby-price') ||
      card.querySelector('.ss-chain-summary, .ss-price-summary, .nearby-price');
    if (!target) return { hasPrice: false, min: null, max: null };
    const text = (target.textContent || '').replace(/,/g, '');
    const nums = [];
    const re = /\$\s*(\d+(?:\.\d{1,2})?)/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const n = parseFloat(m[1]);
      if (Number.isFinite(n) && n > 0) nums.push(n);
    }
    if (!nums.length) return { hasPrice: false, min: null, max: null };
    return {
      hasPrice: true,
      min: Math.min(...nums),
      max: Math.max(...nums),
    };
  }

  function parseDistance(card, isOnline) {
    if (isOnline) return null;
    const text = card.textContent || '';
    const m = text.match(/(?:Closest\s*)?(\d+(?:\.\d+)?)\s*mi\b/i);
    if (!m) return null;
    const d = parseFloat(m[1]);
    return Number.isFinite(d) ? d : null;
  }

  function parseOptionCount(card) {
    const branchCount = card.querySelectorAll('.ss-chain-branches > .nearby-card').length;
    if (branchCount > 0) return branchCount;
    const optRows = card.querySelectorAll('.ss-option-row').length;
    if (optRows > 0) return optRows;
    const countEl = card.querySelector('.ss-chain-count');
    if (countEl) {
      const m = (countEl.textContent || '').match(/(\d+)/);
      if (m) return parseInt(m[1], 10);
    }
    return 1;
  }

  function valueScore(price, dist, dir) {
    if (price == null && dist == null) return dir === 'asc' ? Infinity : -Infinity;
    const p = price != null ? price : (dir === 'asc' ? 999 : 0);
    const d = dist != null ? dist : (dir === 'asc' ? 50 : 0);
    return p + d * 0.6;
  }

  function matchesFilter(meta) {
    if (currentFilter === 'all') return true;
    if (currentFilter === 'priced') return meta.hasPrice;
    if (currentFilter === 'in-store') return !meta.isOnline;
    if (currentFilter === 'online') return meta.isOnline;
    if (currentFilter === 'under-5') return meta.hasPrice && meta.minPrice != null && meta.minPrice < 5;
    return true;
  }

  function compareMeta(a, b) {
    switch (currentSort) {
      case 'price-asc': {
        const av = a.hasPrice ? a.minPrice : Infinity;
        const bv = b.hasPrice ? b.minPrice : Infinity;
        return av !== bv ? av - bv : a.idx - b.idx;
      }
      case 'price-desc': {
        const av = a.hasPrice ? a.maxPrice : -Infinity;
        const bv = b.hasPrice ? b.maxPrice : -Infinity;
        return av !== bv ? bv - av : a.idx - b.idx;
      }
      case 'dist-asc': {
        const av = a.distance != null ? a.distance : Infinity;
        const bv = b.distance != null ? b.distance : Infinity;
        return av !== bv ? av - bv : a.idx - b.idx;
      }
      case 'dist-desc': {
        const av = a.distance != null ? a.distance : -Infinity;
        const bv = b.distance != null ? b.distance : -Infinity;
        return av !== bv ? bv - av : a.idx - b.idx;
      }
      case 'value-best': {
        const av = valueScore(a.hasPrice ? a.minPrice : null, a.distance, 'asc');
        const bv = valueScore(b.hasPrice ? b.minPrice : null, b.distance, 'asc');
        return av !== bv ? av - bv : a.idx - b.idx;
      }
      case 'value-high': {
        const av = valueScore(a.hasPrice ? a.maxPrice : null, a.distance, 'desc');
        const bv = valueScore(b.hasPrice ? b.maxPrice : null, b.distance, 'desc');
        return av !== bv ? bv - av : a.idx - b.idx;
      }
      case 'options-desc':
        return b.options !== a.options ? b.options - a.options : a.idx - b.idx;
      default:
        return a.idx - b.idx;
    }
  }

  function closePopover() {
    const pop = document.getElementById(POPOVER_ID);
    const btn = document.getElementById(BTN_ID);
    if (pop) pop.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function setOrder(el, val) {
    const next = val == null ? '' : String(val);
    if (el.style.order !== next) el.style.order = next;
  }

  function setHiddenClass(el, hide) {
    const has = el.classList.contains('ss-filter-hidden');
    if (hide && !has) el.classList.add('ss-filter-hidden');
    else if (!hide && has) el.classList.remove('ss-filter-hidden');
  }

  function updateVisibilityAndOptions() {
    const wrap = document.getElementById(WRAP_ID);
    const list = document.getElementById('nearby-list');
    const onlineList = document.getElementById('ss-online-list');
    const inStoreCards = list ? Array.from(list.querySelectorAll(':scope > article.nearby-card')) : [];
    const onlineCards = onlineList ? Array.from(onlineList.querySelectorAll(':scope > article.nearby-card')) : [];
    const totalCards = inStoreCards.length + onlineCards.length;

    if (wrap) {
      wrap.hidden = totalCards === 0;
      if (totalCards === 0) closePopover();
    }

    const hasDistanceData = inStoreCards.some((card) => parseDistance(card, false) !== null);
    const select = document.getElementById('ss-sort-select');
    if (select) {
      Array.from(select.options).forEach((opt) => {
        if (DIST_SORTS.has(opt.value)) {
          opt.hidden = !hasDistanceData;
          opt.disabled = !hasDistanceData;
        }
      });
      if (!hasDistanceData && DIST_SORTS.has(currentSort)) {
        currentSort = 'default';
        select.value = 'default';
      }
    }

    const isActive = currentSort !== 'default' || currentFilter !== 'all';
    const btn = document.getElementById(BTN_ID);
    const dot = btn ? btn.querySelector('.ss-filter-dot') : null;
    const resetBtn = document.getElementById('ss-filter-reset');
    if (btn) btn.classList.toggle('is-filtered', isActive);
    if (dot) dot.hidden = !isActive;
    if (resetBtn) resetBtn.hidden = !isActive;

    return { list, onlineList, inStoreCards, onlineCards, totalCards };
  }

  function applySortAndFilter() {
    const { list, onlineList, inStoreCards, onlineCards, totalCards } = updateVisibilityAndOptions();
    if (!list) return;

    const onlineSection = document.getElementById('ss-online-section');
    const isDefault = currentSort === 'default' && currentFilter === 'all';

    // Pure CSS order + class toggle — zero DOM node moves, zero MutationObserver loops!
    if (totalCards === 0 || isDefault) {
      inStoreCards.forEach((c) => {
        setOrder(c, null);
        setHiddenClass(c, false);
      });
      onlineCards.forEach((c) => {
        setOrder(c, null);
        setHiddenClass(c, false);
      });
      if (onlineSection) {
        setOrder(onlineSection, null);
        setHiddenClass(onlineSection, false);
      }
      const emptyEl = document.getElementById(EMPTY_ID);
      if (emptyEl) setHiddenClass(emptyEl, true);
      return;
    }

    const storeMeta = inStoreCards.map((card, idx) => {
      const p = parsePriceRange(card);
      return {
        card,
        idx,
        isOnline: false,
        hasPrice: p.hasPrice,
        minPrice: p.min,
        maxPrice: p.max,
        distance: parseDistance(card, false),
        options: parseOptionCount(card),
      };
    });

    const onlineMeta = onlineCards.map((card, idx) => {
      const p = parsePriceRange(card);
      return {
        card,
        idx,
        isOnline: true,
        hasPrice: p.hasPrice,
        minPrice: p.min,
        maxPrice: p.max,
        distance: null,
        options: parseOptionCount(card),
      };
    });

    let visibleCount = 0;
    storeMeta.forEach((m) => {
      const show = matchesFilter(m);
      setHiddenClass(m.card, !show);
      if (show) visibleCount++;
    });
    onlineMeta.forEach((m) => {
      const show = matchesFilter(m);
      setHiddenClass(m.card, !show);
      if (show) visibleCount++;
    });

    if (currentSort !== 'default') {
      const sortedStore = storeMeta.slice().sort(compareMeta);
      sortedStore.forEach((m, rank) => setOrder(m.card, rank));
      const sortedOnline = onlineMeta.slice().sort(compareMeta);
      sortedOnline.forEach((m, rank) => setOrder(m.card, rank));
      if (onlineSection) setOrder(onlineSection, sortedStore.length + 10);
    } else {
      storeMeta.forEach((m) => setOrder(m.card, null));
      onlineMeta.forEach((m) => setOrder(m.card, null));
      if (onlineSection) setOrder(onlineSection, null);
    }

    if (onlineSection) {
      const anyOnlineVisible = onlineMeta.some((m) => !m.card.classList.contains('ss-filter-hidden'));
      setHiddenClass(onlineSection, !anyOnlineVisible);
    }

    let emptyEl = document.getElementById(EMPTY_ID);
    if (visibleCount === 0) {
      if (!emptyEl && list.parentNode) {
        emptyEl = document.createElement('p');
        emptyEl.id = EMPTY_ID;
        emptyEl.className = 'ss-filter-empty';
        emptyEl.textContent = 'No results match this filter. Try switching back to "All".';
        list.parentNode.insertBefore(emptyEl, list.nextSibling);
      }
      if (emptyEl) setHiddenClass(emptyEl, false);
    } else if (emptyEl) {
      setHiddenClass(emptyEl, true);
    }
  }

  function scheduleApply() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(applySortAndFilter, 250);
  }

  function mountControl() {
    if (document.getElementById(WRAP_ID)) return;
    const heading = document.querySelector('.nearby-results .results-heading');
    if (!heading) return;

    // Place Filter icon + small text cleanly on the right side of the heading row
    const oldIcon = heading.querySelector('.results-icon');
    const wrap = document.createElement('div');
    wrap.id = WRAP_ID;
    wrap.className = 'ss-filter-wrap';
    wrap.hidden = true;
    wrap.innerHTML = `
      <button type="button" id="${BTN_ID}" class="ss-filter-btn" aria-haspopup="true" aria-expanded="false" aria-controls="${POPOVER_ID}" title="Sort &amp; filter results">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <line x1="4" y1="6" x2="20" y2="6"></line>
          <line x1="7" y1="12" x2="17" y2="12"></line>
          <line x1="10" y1="18" x2="14" y2="18"></line>
        </svg>
        <span>Filter</span>
        <span class="ss-filter-dot" hidden aria-hidden="true"></span>
      </button>
      <div id="${POPOVER_ID}" class="ss-filter-popover" role="dialog" aria-label="Sort and filter results" hidden>
        <div class="ss-pop-header">
          <span class="ss-pop-title">Sort &amp; filter</span>
          <button type="button" id="ss-filter-reset" class="ss-filter-reset" hidden>Reset</button>
        </div>
        <label for="ss-sort-select" class="ss-pop-label">Sort by</label>
        <select id="ss-sort-select" class="ss-sort-select">
          <option value="default">Best match</option>
          <option value="price-asc">Price: Lowest to highest</option>
          <option value="price-desc">Price: Highest to lowest</option>
          <option value="dist-asc" hidden disabled>Distance: Closest first</option>
          <option value="dist-desc" hidden disabled>Distance: Furthest first</option>
          <option value="value-best" hidden disabled>Value: Cheapest nearby</option>
          <option value="value-high" hidden disabled>Value: Priciest nearby</option>
          <option value="options-desc">Most options</option>
        </select>
        <span class="ss-pop-label">Quick filter</span>
        <div class="ss-chip-row" role="group" aria-label="Quick filters">
          <button type="button" class="ss-chip is-active" data-filter="all">All</button>
          <button type="button" class="ss-chip" data-filter="priced">Priced</button>
          <button type="button" class="ss-chip" data-filter="in-store">In-store</button>
          <button type="button" class="ss-chip" data-filter="online">Online</button>
          <button type="button" class="ss-chip" data-filter="under-5">Under $5</button>
        </div>
      </div>
    `;

    if (oldIcon) {
      heading.insertBefore(wrap, oldIcon);
    } else {
      heading.appendChild(wrap);
    }

    const btn = wrap.querySelector('#' + BTN_ID);
    const pop = wrap.querySelector('#' + POPOVER_ID);
    const select = wrap.querySelector('#ss-sort-select');
    const resetBtn = wrap.querySelector('#ss-filter-reset');

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = pop.hidden;
      pop.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    select.addEventListener('change', () => {
      currentSort = select.value;
      applySortAndFilter();
      closePopover();
    });

    wrap.querySelectorAll('.ss-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        currentFilter = chip.dataset.filter || 'all';
        wrap.querySelectorAll('.ss-chip').forEach((b) => b.classList.toggle('is-active', b === chip));
        applySortAndFilter();
        closePopover();
      });
    });

    resetBtn.addEventListener('click', () => {
      currentSort = 'default';
      currentFilter = 'all';
      select.value = 'default';
      wrap.querySelectorAll('.ss-chip').forEach((b) => b.classList.toggle('is-active', b.dataset.filter === 'all'));
      applySortAndFilter();
      closePopover();
    });

    document.addEventListener('click', (e) => {
      if (!wrap.contains(e.target)) closePopover();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closePopover();
    });
  }

  function init() {
    mountControl();
    const list = document.getElementById('nearby-list');
    if (list) {
      observer = new MutationObserver(() => {
        scheduleApply();
      });
      observer.observe(list, { childList: true, subtree: true });
    }
    updateVisibilityAndOptions();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
