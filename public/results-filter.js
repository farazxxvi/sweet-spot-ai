(function () {
  'use strict';

  const WRAP_ID = 'ss-filter-wrap';
  const BTN_ID = 'ss-filter-toggle';
  const POPOVER_ID = 'ss-filter-popover';
  const EMPTY_ID = 'ss-filter-empty';

  const DIST_SORTS = new Set(['dist-asc', 'dist-desc', 'value-best', 'value-high']);

  let currentSort = 'default';
  let currentFilter = 'all';
  let origCounter = 0;
  let wasModified = false;
  let observer = null;
  let observedList = null;
  let isApplying = false;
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

  function ensureOrigIndex(card) {
    if (!card.dataset.ssOrigIdx) {
      card.dataset.ssOrigIdx = String(origCounter++);
    }
    return parseInt(card.dataset.ssOrigIdx, 10);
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
        return av !== bv ? av - bv : a.origIdx - b.origIdx;
      }
      case 'price-desc': {
        const av = a.hasPrice ? a.maxPrice : -Infinity;
        const bv = b.hasPrice ? b.maxPrice : -Infinity;
        return av !== bv ? bv - av : a.origIdx - b.origIdx;
      }
      case 'dist-asc': {
        const av = a.distance != null ? a.distance : Infinity;
        const bv = b.distance != null ? b.distance : Infinity;
        return av !== bv ? av - bv : a.origIdx - b.origIdx;
      }
      case 'dist-desc': {
        const av = a.distance != null ? a.distance : -Infinity;
        const bv = b.distance != null ? b.distance : -Infinity;
        return av !== bv ? bv - av : a.origIdx - b.origIdx;
      }
      case 'value-best': {
        const av = valueScore(a.hasPrice ? a.minPrice : null, a.distance, 'asc');
        const bv = valueScore(b.hasPrice ? b.minPrice : null, b.distance, 'asc');
        return av !== bv ? av - bv : a.origIdx - b.origIdx;
      }
      case 'value-high': {
        const av = valueScore(a.hasPrice ? a.maxPrice : null, a.distance, 'desc');
        const bv = valueScore(b.hasPrice ? b.maxPrice : null, b.distance, 'desc');
        return av !== bv ? bv - av : a.origIdx - b.origIdx;
      }
      case 'options-desc':
        return b.options !== a.options ? b.options - a.options : a.origIdx - b.origIdx;
      default:
        return a.origIdx - b.origIdx;
    }
  }

  function closePopover() {
    const pop = document.getElementById(POPOVER_ID);
    const btn = document.getElementById(BTN_ID);
    if (pop) pop.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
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

  function observeList(list) {
    if (!observer || !list) return;
    observedList = list;
    observer.observe(list, { childList: true, subtree: true });
  }

  function applySortAndFilter() {
    if (isApplying) return;
    const { list, onlineList, inStoreCards, onlineCards, totalCards } = updateVisibilityAndOptions();

    const isDefaultState = currentSort === 'default' && currentFilter === 'all';
    // Never touch the DOM while streaming results if no sort/filter is active
    if (totalCards === 0 || (isDefaultState && !wasModified)) {
      return;
    }

    if (!list) return;
    const onlineSection = document.getElementById('ss-online-section');

    isApplying = true;
    if (observer) observer.disconnect();
    try {
      const storeMeta = inStoreCards.map((card) => {
        const p = parsePriceRange(card);
        return {
          card,
          isOnline: false,
          hasPrice: p.hasPrice,
          minPrice: p.min,
          maxPrice: p.max,
          distance: parseDistance(card, false),
          options: parseOptionCount(card),
          origIdx: ensureOrigIndex(card),
        };
      });

      const onlineMeta = onlineCards.map((card) => {
        const p = parsePriceRange(card);
        return {
          card,
          isOnline: true,
          hasPrice: p.hasPrice,
          minPrice: p.min,
          maxPrice: p.max,
          distance: null,
          options: parseOptionCount(card),
          origIdx: ensureOrigIndex(card),
        };
      });

      if (isDefaultState) {
        storeMeta.forEach((m) => { m.card.hidden = false; });
        onlineMeta.forEach((m) => { m.card.hidden = false; });
        storeMeta.sort((a, b) => a.origIdx - b.origIdx);
        onlineMeta.sort((a, b) => a.origIdx - b.origIdx);
        storeMeta.forEach((m) => list.appendChild(m.card));
        if (onlineSection) {
          const firstUnpriced = storeMeta.find((m) => !m.hasPrice);
          if (firstUnpriced && firstUnpriced.card.parentNode === list) {
            list.insertBefore(onlineSection, firstUnpriced.card);
          } else {
            list.appendChild(onlineSection);
          }
          onlineSection.hidden = false;
        }
        if (onlineList) onlineMeta.forEach((m) => onlineList.appendChild(m.card));
        const emptyEl = document.getElementById(EMPTY_ID);
        if (emptyEl && emptyEl.parentNode) emptyEl.remove();
        wasModified = false;
        updateVisibilityAndOptions();
        return;
      }

      let visibleCount = 0;
      storeMeta.forEach((m) => {
        const show = matchesFilter(m);
        if (m.card.hidden !== !show) m.card.hidden = !show;
        if (show) visibleCount++;
      });
      onlineMeta.forEach((m) => {
        const show = matchesFilter(m);
        if (m.card.hidden !== !show) m.card.hidden = !show;
        if (show) visibleCount++;
      });

      if (currentSort !== 'default') {
        storeMeta.sort(compareMeta);
        onlineMeta.sort(compareMeta);
        storeMeta.forEach((m) => list.appendChild(m.card));
        if (onlineSection) list.appendChild(onlineSection);
        if (onlineList) onlineMeta.forEach((m) => onlineList.appendChild(m.card));
      }

      if (onlineSection) {
        const anyOnlineVisible = onlineMeta.some((m) => !m.card.hidden);
        if (onlineSection.hidden !== !anyOnlineVisible) {
          onlineSection.hidden = !anyOnlineVisible;
        }
      }

      let emptyEl = document.getElementById(EMPTY_ID);
      if (visibleCount === 0) {
        if (!emptyEl) {
          emptyEl = document.createElement('p');
          emptyEl.id = EMPTY_ID;
          emptyEl.className = 'ss-filter-empty';
          emptyEl.textContent = 'No results match this filter. Try switching back to "All".';
        }
        if (emptyEl.parentNode !== list) list.appendChild(emptyEl);
      } else if (emptyEl && emptyEl.parentNode) {
        emptyEl.remove();
      }

      wasModified = true;
      updateVisibilityAndOptions();
    } finally {
      isApplying = false;
      observeList(observedList || list);
    }
  }

  function scheduleApply() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(applySortAndFilter, 350);
  }

  function mountControl() {
    let wrap = document.getElementById(WRAP_ID);
    const quickRow = document.querySelector('.discovery-quick');
    const searchForm = document.getElementById('search-form');
    const targetParent = quickRow || (searchForm ? searchForm.parentNode : null);
    if (!targetParent) return;

    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = WRAP_ID;
      wrap.className = 'ss-filter-wrap';
      wrap.hidden = true;
      wrap.innerHTML = `
        <button type="button" id="${BTN_ID}" class="discovery-quick-button ss-filter-btn" aria-haspopup="true" aria-expanded="false" aria-controls="${POPOVER_ID}" title="Sort &amp; filter results">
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
      });

      wrap.querySelectorAll('.ss-chip').forEach((chip) => {
        chip.addEventListener('click', () => {
          currentFilter = chip.dataset.filter || 'all';
          wrap.querySelectorAll('.ss-chip').forEach((b) => b.classList.toggle('is-active', b === chip));
          applySortAndFilter();
        });
      });

      resetBtn.addEventListener('click', () => {
        currentSort = 'default';
        currentFilter = 'all';
        select.value = 'default';
        wrap.querySelectorAll('.ss-chip').forEach((b) => b.classList.toggle('is-active', b.dataset.filter === 'all'));
        applySortAndFilter();
      });

      document.addEventListener('click', (e) => {
        if (!wrap.contains(e.target)) closePopover();
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closePopover();
      });
    }

    if (quickRow && wrap.parentNode !== quickRow) {
      quickRow.appendChild(wrap);
    } else if (!quickRow && searchForm && wrap.parentNode !== searchForm.parentNode) {
      searchForm.parentNode.insertBefore(wrap, searchForm.nextSibling);
    }
  }

  function init() {
    mountControl();
    if (!document.querySelector('.discovery-quick')) {
      setTimeout(mountControl, 450);
    }

    const list = document.getElementById('nearby-list');
    if (list) {
      observer = new MutationObserver(() => {
        if (!isApplying) scheduleApply();
      });
      observeList(list);
    }
    updateVisibilityAndOptions();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
