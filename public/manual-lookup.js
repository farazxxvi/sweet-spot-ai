(() => {
  'use strict';

  const TOGGLE_ID = 'ss-manual-lookup-toggle';
  const PANEL_ID = 'ss-manual-lookup-panel';
  const INPUT_ID = 'ss-manual-lookup-input';
  const EMPTY_ID = 'ss-manual-lookup-empty';
  const ACTIONS_ID = 'ss-results-actions';
  const PROTO = 'https://';

  const STORE_GROUPS = [
    {
      label: 'In-store / Grocery',
      stores: [
        { name: 'Walmart', host: 'www.walmart.com', path: '/search?q=' },
        { name: 'Target', host: 'www.target.com', path: '/s?searchTerm=' },
        { name: "Trader Joe's", host: 'www.traderjoes.com', path: '/home/search?q=' },
        { name: 'Family Dollar', host: 'www.familydollar.com', path: '/searchresults?Ntt=' },
        { name: 'Dollar Tree', host: 'www.dollartree.com', path: '/searchresults?Ntt=' },
        { name: 'Dollar General', host: 'www.dollargeneral.com', path: '/product-search.html?q=' },
        { name: '7-Eleven', host: 'www.7now.com', path: '/search?q=' },
        { name: "Giunta's Meat Farms", host: 'giuntas.instacart.com', path: '/store/giuntas-meat-farms/s?k=' },
        { name: "Uncle Giuseppe's", host: 'order.uncleg.com', path: '/store/uncle-giuseppes/s?k=' }
      ]
    },
    {
      label: 'Delivery',
      stores: [
        { name: 'Instacart', host: 'www.instacart.com', path: '/store/s?k=' },
        { name: 'DoorDash', host: 'www.doordash.com', path: '/search/store/', suffix: '/' },
        { name: 'Uber Eats', host: 'www.ubereats.com', path: '/search?q=' }
      ]
    },
    {
      label: 'Online',
      stores: [
        { name: 'Amazon', host: 'www.amazon.com', path: '/s?k=' },
        { name: 'eBay', host: 'www.ebay.com', path: '/sch/i.html?_nkw=' }
      ]
    },
    {
      label: 'Nutrition DB',
      stores: [
        { name: 'Open Food Facts US', host: 'us.openfoodfacts.org', path: '/cgi/search.pl?search_terms=' }
      ]
    }
  ];

  let userEditedQuickInput = false;
  let storeLinks = [];
  let quickInputEl = null;
  let emptyMsgEl = null;
  let panelEl = null;
  let toggleBtnEl = null;

  function buildStoreUrl(store, query) {
    const encoded = encodeURIComponent(query);
    return PROTO + store.host + store.path + encoded + (store.suffix || '');
  }

  function updateLinks(rawQuery) {
    const query = (rawQuery || '').trim();
    const hasQuery = query.length > 0;

    if (emptyMsgEl) {
      emptyMsgEl.hidden = hasQuery;
    }

    for (let i = 0; i < storeLinks.length; i += 1) {
      const entry = storeLinks[i];
      if (hasQuery) {
        entry.el.href = buildStoreUrl(entry.store, query);
        entry.el.removeAttribute('aria-disabled');
        entry.el.classList.remove('is-disabled');
        entry.el.removeAttribute('tabindex');
      } else {
        entry.el.removeAttribute('href');
        entry.el.setAttribute('aria-disabled', 'true');
        entry.el.classList.add('is-disabled');
        entry.el.setAttribute('tabindex', '-1');
      }
    }
  }

  function getMainQuery() {
    const mainInput = document.getElementById('item');
    return mainInput ? (mainInput.value || '').trim() : '';
  }

  function syncFromMain(force) {
    if (!quickInputEl) return;
    if (userEditedQuickInput && !force) return;
    const val = getMainQuery();
    quickInputEl.value = val;
    if (force) userEditedQuickInput = false;
    updateLinks(val);
  }

  function setPanelOpen(open) {
    if (!panelEl || !toggleBtnEl) return;
    panelEl.hidden = !open;
    toggleBtnEl.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggleBtnEl.classList.toggle('is-open', open);

    if (open) {
      if (!userEditedQuickInput) {
        syncFromMain(false);
      } else {
        updateLinks(quickInputEl ? quickInputEl.value : '');
      }
    }
  }

  function buildPanel() {
    const panel = document.createElement('section');
    panel.id = PANEL_ID;
    panel.className = 'ss-manual-panel';
    panel.setAttribute('aria-label', 'Direct manual store lookup');
    panel.hidden = true;

    const header = document.createElement('div');
    header.className = 'ss-manual-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'ss-manual-title-wrap';

    const title = document.createElement('h4');
    title.className = 'ss-manual-title';
    title.textContent = 'Manual store lookup';

    const hint = document.createElement('p');
    hint.className = 'ss-manual-hint';
    hint.textContent = 'Direct store searches — 0 API credits used. Pick any store to open results in a new tab.';

    titleWrap.appendChild(title);
    titleWrap.appendChild(hint);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ss-manual-close';
    closeBtn.setAttribute('aria-label', 'Close manual lookup');
    closeBtn.textContent = '\u00d7';
    closeBtn.addEventListener('click', () => {
      setPanelOpen(false);
      if (toggleBtnEl) toggleBtnEl.focus();
    });

    header.appendChild(titleWrap);
    header.appendChild(closeBtn);
    panel.appendChild(header);

    const inputRow = document.createElement('div');
    inputRow.className = 'ss-manual-input-row';

    const inputLabel = document.createElement('label');
    inputLabel.className = 'visually-hidden';
    inputLabel.setAttribute('for', INPUT_ID);
    inputLabel.textContent = 'Item to search across stores';

    const input = document.createElement('input');
    input.type = 'search';
    input.id = INPUT_ID;
    input.className = 'ss-manual-input';
    input.placeholder = 'Type an item (e.g. Oreos, vanilla ice cream)...';
    input.maxLength = 150;
    input.autocomplete = 'off';

    input.addEventListener('input', () => {
      userEditedQuickInput = true;
      updateLinks(input.value);
    });

    inputRow.appendChild(inputLabel);
    inputRow.appendChild(input);
    panel.appendChild(inputRow);

    const emptyMsg = document.createElement('p');
    emptyMsg.id = EMPTY_ID;
    emptyMsg.className = 'ss-manual-empty';
    emptyMsg.textContent = 'Enter an item above to search stores';
    panel.appendChild(emptyMsg);

    const groupsWrap = document.createElement('div');
    groupsWrap.className = 'ss-manual-groups';

    storeLinks = [];
    for (let g = 0; g < STORE_GROUPS.length; g += 1) {
      const group = STORE_GROUPS[g];
      const groupEl = document.createElement('div');
      groupEl.className = 'ss-manual-group';

      const groupLabel = document.createElement('div');
      groupLabel.className = 'ss-manual-group-label';
      groupLabel.textContent = group.label;

      const chipRow = document.createElement('div');
      chipRow.className = 'ss-manual-chips';

      for (let s = 0; s < group.stores.length; s += 1) {
        const store = group.stores[s];
        const link = document.createElement('a');
        link.className = 'ss-manual-chip is-disabled';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.setAttribute('aria-disabled', 'true');
        link.setAttribute('tabindex', '-1');
        link.textContent = store.name;

        link.addEventListener('click', (evt) => {
          if (link.getAttribute('aria-disabled') === 'true') {
            evt.preventDefault();
          }
        });

        chipRow.appendChild(link);
        storeLinks.push({ store: store, el: link });
      }

      groupEl.appendChild(groupLabel);
      groupEl.appendChild(chipRow);
      groupsWrap.appendChild(groupEl);
    }

    panel.appendChild(groupsWrap);

    quickInputEl = input;
    emptyMsgEl = emptyMsg;
    panelEl = panel;

    return panel;
  }

  function buildToggleButton() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = TOGGLE_ID;
    btn.className = 'ss-manual-toggle';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', PANEL_ID);
    btn.title = 'Open direct store lookup (0 API credits)';

    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('width', '14');
    icon.setAttribute('height', '14');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '2');
    icon.setAttribute('stroke-linecap', 'round');
    icon.setAttribute('stroke-linejoin', 'round');
    icon.setAttribute('aria-hidden', 'true');

    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('cx', '11');
    circle.setAttribute('cy', '11');
    circle.setAttribute('r', '7');

    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', '20');
    line.setAttribute('y1', '20');
    line.setAttribute('x2', '16.2');
    line.setAttribute('y2', '16.2');

    icon.appendChild(circle);
    icon.appendChild(line);

    const label = document.createElement('span');
    label.className = 'ss-manual-toggle-label';
    label.textContent = 'Manual lookup';

    btn.appendChild(icon);
    btn.appendChild(label);

    btn.addEventListener('click', () => {
      const willOpen = panelEl ? panelEl.hidden : true;
      setPanelOpen(willOpen);
    });

    toggleBtnEl = btn;
    return btn;
  }

  function placeButtonNextToFilter(heading, btn) {
    const filterWrap = document.getElementById('ss-filter-wrap');
    if (filterWrap && filterWrap.parentNode === heading) {
      let actions = document.getElementById(ACTIONS_ID);
      if (!actions) {
        actions = document.createElement('div');
        actions.id = ACTIONS_ID;
        actions.className = 'ss-manual-actions';
        heading.insertBefore(actions, filterWrap);
        actions.appendChild(btn);
        actions.appendChild(filterWrap);
      } else if (!btn.parentNode || btn.parentNode !== actions) {
        actions.insertBefore(btn, actions.firstChild);
      }
      return true;
    }

    const filterToggle = document.getElementById('ss-filter-toggle');
    if (filterToggle && filterToggle.parentNode) {
      filterToggle.parentNode.insertBefore(btn, filterToggle);
      return true;
    }

    return false;
  }

  function mount() {
    if (document.getElementById(TOGGLE_ID)) return;

    const resultsContainer = document.querySelector('.nearby-results');
    const heading = document.querySelector('.nearby-results .results-heading');
    if (!resultsContainer || !heading) return;

    const btn = buildToggleButton();
    const panel = buildPanel();

    if (!placeButtonNextToFilter(heading, btn)) {
      const actions = document.createElement('div');
      actions.id = ACTIONS_ID;
      actions.className = 'ss-manual-actions';
      actions.appendChild(btn);
      const oldIcon = heading.querySelector('.results-icon');
      if (oldIcon) {
        heading.insertBefore(actions, oldIcon);
      } else {
        heading.appendChild(actions);
      }

      // If results-filter.js mounts slightly later, group them cleanly once.
      setTimeout(() => {
        const fw = document.getElementById('ss-filter-wrap');
        if (fw && fw.parentNode === heading && actions.parentNode === heading) {
          actions.appendChild(fw);
        }
      }, 300);
    }

    if (heading.nextSibling) {
      resultsContainer.insertBefore(panel, heading.nextSibling);
    } else {
      resultsContainer.appendChild(panel);
    }

    const mainInput = document.getElementById('item');
    if (mainInput) {
      mainInput.addEventListener('input', () => {
        if (!userEditedQuickInput) {
          syncFromMain(false);
        }
      });
    }

    const searchForm = document.getElementById('search-form');
    if (searchForm) {
      searchForm.addEventListener('submit', () => {
        syncFromMain(true);
      });
    }

    document.addEventListener('keydown', (evt) => {
      if (evt.key === 'Escape' && panelEl && !panelEl.hidden) {
        setPanelOpen(false);
        if (toggleBtnEl) toggleBtnEl.focus();
      }
    });

    syncFromMain(true);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
})();
