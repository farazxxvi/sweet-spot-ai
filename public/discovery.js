(() => {
  'use strict';
  const form = document.querySelector('#search-form');
  const input = document.querySelector('#item');
  const nearby = document.querySelector('#nearby-list');
  const recent = document.querySelector('.recent');
  if (!form || !input || !recent) return;

  const sweets = [
    {n:'Oreo cookies',t:'cookie',g:'chocolate crunchy creamy sandwich',b:'7622201735296'},
    {n:'Golden Oreo',t:'cookie',g:'vanilla creamy crunchy sandwich'},
    {n:'Double Stuf Oreo',t:'cookie',g:'chocolate extra creamy sandwich'},
    {n:'Chips Ahoy! Original',t:'cookie',g:'chocolate chip crunchy'},
    {n:'Chips Ahoy! Chewy',t:'cookie',g:'chocolate chip soft chewy'},
    {n:'Biscoff cookies',t:'cookie',g:'caramel spiced crunchy biscuit'},
    {n:'Nutter Butter',t:'cookie',g:'peanut butter creamy crunchy'},
    {n:'Pepperidge Farm Milano',t:'cookie',g:'dark chocolate buttery crisp'},
    {n:'Famous Amos Chocolate Chip',t:'cookie',g:'chocolate chip bite crunchy'},
    {n:'Tate’s Bake Shop Chocolate Chip',t:'cookie',g:'thin crispy buttery'},
    {n:'Pocky Chocolate',t:'cookie',g:'japanese biscuit stick crunchy'},
    {n:'Pocky Strawberry',t:'cookie',g:'japanese biscuit fruity creamy'},
    {n:'Nutella B-ready',t:'cookie',g:'hazelnut wafer creamy chocolate'},
    {n:'Lorna Doone shortbread',t:'cookie',g:'buttery classic shortbread'},
    {n:'Kinder Bueno',t:'chocolate',g:'creamy crunchy hazelnut wafer',b:'009800000555'},
    {n:'Reese’s Peanut Butter Cups',t:'chocolate',g:'peanut butter creamy salty',b:'034000004409'},
    {n:'Snickers',t:'chocolate',g:'caramel peanuts nougat chewy',b:'7896423414783'},
    {n:'M&M’s Milk Chocolate',t:'chocolate',g:'crunchy colorful candy shell',b:'040000000310'},
    {n:'Peanut M&M’s',t:'chocolate',g:'peanut crunchy colorful'},
    {n:'Kit Kat',t:'chocolate',g:'crunchy wafer bar',b:'7891000248799'},
    {n:'Twix',t:'chocolate',g:'caramel crunchy shortbread',b:'5000159559409'},
    {n:'Ferrero Rocher',t:'chocolate',g:'hazelnut crispy wafer luxury'},
    {n:'Lindt Lindor Truffles',t:'chocolate',g:'milk smooth melting truffle'},
    {n:'Ghirardelli Caramel Squares',t:'chocolate',g:'dark sea salt caramel'},
    {n:'Hershey’s Cookies ’n’ Creme',t:'chocolate',g:'white crunchy cookie bar'},
    {n:'Milky Way',t:'chocolate',g:'caramel soft nougat'},
    {n:'3 Musketeers',t:'chocolate',g:'fluffy light nougat bar'},
    {n:'Butterfinger',t:'chocolate',g:'peanut butter crisp flaky'},
    {n:'Heath Bar',t:'chocolate',g:'english toffee crunchy'},
    {n:'Toblerone',t:'chocolate',g:'swiss honey almond nougat'},
    {n:'Ritter Sport Marzipan',t:'chocolate',g:'dark almond marzipan'},
    {n:'Tony’s Chocolonely Milk Caramel Sea Salt',t:'chocolate',g:'chunky caramel salty'},
    {n:'Rolo',t:'chocolate',g:'chewy caramel bite'},
    {n:'York Peppermint Pattie',t:'chocolate',g:'dark cool mint fresh'},
    {n:'Whoppers',t:'chocolate',g:'malted milk ball crunchy'},
    {n:'Milk Duds',t:'chocolate',g:'chewy caramel movie candy'},
    {n:'Skittles',t:'candy',g:'fruity chewy colorful',b:'040000001607'},
    {n:'Sour Patch Kids',t:'candy',g:'sour fruity chewy tangy',b:'070462098358'},
    {n:'Sour Patch Watermelon',t:'candy',g:'sour watermelon fruity chewy'},
    {n:'Haribo Goldbears',t:'candy',g:'fruity gummy chewy classic',b:'042238302410'},
    {n:'Trolli Sour Brite Crawlers',t:'candy',g:'sour gummy worms tangy'},
    {n:'Swedish Fish',t:'candy',g:'berry chewy red soft'},
    {n:'Starburst',t:'candy',g:'juicy fruity chewy square'},
    {n:'Hi-Chew',t:'candy',g:'japanese chewy fruity mango'},
    {n:'Airheads',t:'candy',g:'taffy fruity chewy tangy'},
    {n:'Nerds Gummy Clusters',t:'candy',g:'crunchy tangy gummy fruity'},
    {n:'Jolly Rancher',t:'candy',g:'hard fruity bold sweet'},
    {n:'Mike and Ike',t:'candy',g:'chewy fruity colorful'},
    {n:'Lifesavers Gummies',t:'candy',g:'soft fruity gummy rings'},
    {n:'Albanese Gummi Bears',t:'candy',g:'soft fruity gourmet gummy'},
    {n:'Reese’s Pieces',t:'candy',g:'peanut butter crunchy shell'},
    {n:'Warheads Sour Candy',t:'candy',g:'extreme sour tangy hard'},
    {n:'Ben & Jerry’s Half Baked',t:'frozen',g:'ice cream cookie dough brownie'},
    {n:'Ben & Jerry’s Cherry Garcia',t:'frozen',g:'ice cream cherry chocolate'},
    {n:'Häagen-Dazs Vanilla Bean',t:'frozen',g:'creamy rich vanilla cold'},
    {n:'Magnum Double Caramel',t:'frozen',g:'bar chocolate shell caramel'},
    {n:'Talenti Gelato Mediterranean Mint',t:'frozen',g:'gelato mint chip cold'},
    {n:'Drumstick Ice Cream Cone',t:'frozen',g:'waffle cone peanuts chocolate'},
    {n:'Outshine Fruit Bars',t:'frozen',g:'popsicle fruity refreshing'},
    {n:'Mochi Ice Cream',t:'frozen',g:'japanese chewy cold creamy'},
    {n:'Krispy Kreme Original Glazed',t:'bakery',g:'donut soft sweet glazed'},
    {n:'Little Debbie Cosmic Brownies',t:'bakery',g:'fudge brownie sprinkles cake'},
    {n:'Hostess CupCakes',t:'bakery',g:'chocolate cake cream frosting'},
    {n:'Twinkies',t:'bakery',g:'golden sponge cake cream'},
    {n:'Entenmann’s Chocolate Donuts',t:'bakery',g:'rich chocolate coated donut'},
    {n:'Pop-Tarts Frosted Strawberry',t:'bakery',g:'toaster pastry strawberry icing'},
    {n:'Cinnamon Rolls',t:'bakery',g:'warm icing cinnamon pastry'},
    {n:'Chocolate Croissant',t:'bakery',g:'flaky buttery bakery pastry'},
    {n:'Rice Krispies Treats',t:'snack',g:'marshmallow crispy chewy bar'},
    {n:'Kettle Corn',t:'snack',g:'sweet salty crunchy popcorn'},
    {n:'Chocolate Covered Pretzels',t:'snack',g:'sweet salty crunchy'},
    {n:'Strawberries and Cream Milk',t:'drink',g:'sweet creamy cold drink'}
  ].map(x => ({ name: x.n, type: x.t, tags: x.g, barcode: x.b }));

  const LABELS = { all:'All', cookie:'Cookies', chocolate:'Chocolate', candy:'Candy', frozen:'Ice Cream', bakery:'Bakery', snack:'Snacks', drink:'Drinks' };
  const ICONS = { cookie:'🍪', chocolate:'🍫', candy:'🍬', frozen:'🍨', bakery:'🥐', snack:'🍿', drink:'🥤' };
  const sKey = 'sweetspot.favorite-sweets.v1', pKey = 'sweetspot.favorite-shops.v1';
  const read = k => { try { const v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
  const btn = (x, c) => { const b = el('button', c, x); b.type = 'button'; return b; };
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const safeDir = v => { try { const u = new URL(v); return u.protocol === 'https:' && u.hostname === 'www.google.com' && u.pathname === '/maps/dir/' && u.searchParams.has('destination'); } catch { return false; } };

  let favSweets = read(sKey).filter(x => typeof x === 'string' && x.trim() && x.length <= 150).slice(0, 100);
  let favShops = read(pKey).filter(x => x && typeof x.name === 'string' && safeDir(x.href));
  let cat = 'all', showAll = false;
  const pick = (name, go = false) => { input.value = name; sug.hidden = true; input.setAttribute('aria-expanded', 'false'); go ? form.requestSubmit() : input.focus(); };

  const photoCache = new Map();
  function photoFor(sw) {
    if (photoCache.has(sw.name)) return photoCache.get(sw.name);
    const base = (window.SWEET_TREAT_API_BASE || '').trim().replace(/\/$/, '');
    const p = fetch(`${base}/api/sweet-photo?q=${encodeURIComponent(sw.name)}`, { signal: AbortSignal.timeout(6000) })
      .then(r => (r.ok ? r.json() : null))
      .then(d => (typeof d?.url === 'string' && d.url.startsWith('https://') ? d.url : null))
      .catch(() => null)
      .then(async u => {
        if (u) return u;
        if (!sw.barcode) return null;
        try {
          const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${sw.barcode}.json?fields=selected_images,image_front_url`, { signal: AbortSignal.timeout(6000), credentials: 'omit' });
          if (!r.ok) return null;
          const d = await r.json(), disp = d?.product?.selected_images?.front?.display;
          const c = disp?.en || (disp && Object.values(disp)[0]) || d?.product?.image_front_url;
          if (!c) return null;
          const parsed = new URL(c);
          return parsed.protocol === 'https:' && parsed.hostname === 'images.openfoodfacts.org' ? parsed.href : null;
        } catch { return null; }
      });
    photoCache.set(sw.name, p);
    return p;
  }

  function picture(sw) {
    const f = el('span', `discovery-picture discovery-picture--${sw.type}`);
    const fb = el('span', 'discovery-picture-icon', ICONS[sw.type] || '🍬');
    fb.setAttribute('aria-hidden', 'true'); f.append(fb);
    const load = () => photoFor(sw).then(u => {
      if (!u || !f.isConnected) return;
      const img = el('img'); img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => img.remove(), { once: true });
      img.addEventListener('load', () => {
        const ratio = img.naturalHeight / (img.naturalWidth || 1);
        if (img.naturalWidth < 120 || img.naturalHeight < 120 || ratio > 2.1 || ratio < 0.42) { img.remove(); return; }
        fb.hidden = true;
      }, { once: true });
      img.src = u; f.append(img);
    });
    if ('IntersectionObserver' in window) {
      const o = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { o.disconnect(); load(); } }, { rootMargin: '120px' });
      o.observe(f);
    } else load();
    return f;
  }

  const isFav = n => favSweets.some(x => norm(x) === norm(n));
  const toggleFav = n => { favSweets = isFav(n) ? favSweets.filter(x => norm(x) !== norm(n)) : [...favSweets, n].slice(-100); save(sKey, favSweets); renderFavs(); renderPop(); renderSug(); };
  const heart = n => { const s = isFav(n), b = btn(s ? '♥' : '♡', 'discovery-heart'); b.setAttribute('aria-pressed', String(s)); b.setAttribute('aria-label', `${s ? 'Remove' : 'Save'} ${n}`); b.addEventListener('click', () => toggleFav(n)); return b; };

  const sug = el('div', 'discovery-suggestions'); sug.id = 'sweet-suggestions'; sug.hidden = true; sug.setAttribute('role', 'listbox'); form.after(sug);
  input.setAttribute('role', 'combobox'); input.setAttribute('aria-controls', sug.id); input.setAttribute('aria-expanded', 'false'); input.setAttribute('autocomplete', 'off');
  function renderSug() {
    const q = norm(input.value), items = q ? sweets.filter(s => norm(`${s.name} ${s.tags} ${s.type}`).includes(q)).slice(0, 8) : [];
    sug.replaceChildren();
    if (!items.length || document.activeElement !== input) { sug.hidden = true; input.setAttribute('aria-expanded', 'false'); return; }
    items.forEach(sw => { const r = btn('', 'discovery-suggestion'); r.setAttribute('role', 'option'); r.append(picture(sw), el('span', '', sw.name)); r.addEventListener('mousedown', e => e.preventDefault()); r.addEventListener('click', () => pick(sw.name)); sug.append(r); });
    sug.hidden = false; input.setAttribute('aria-expanded', 'true');
  }
  input.addEventListener('input', renderSug); input.addEventListener('focus', renderSug);
  document.addEventListener('click', e => { if (!sug.contains(e.target) && e.target !== input) { sug.hidden = true; input.setAttribute('aria-expanded', 'false'); } });

  const quick = el('div', 'discovery-quick'), status = el('span', 'discovery-quick-status'); status.setAttribute('role', 'status');
  const surp = btn('Surprise me', 'discovery-quick-button');
  surp.addEventListener('click', () => { const c = sweets.filter(s => s.name !== input.value), s = c[Math.floor(Math.random() * c.length)]; pick(s.name); status.textContent = `Try ${s.name}.`; });
  const saveCur = btn('♡ Save this sweet', 'discovery-quick-button');
  saveCur.addEventListener('click', () => { const n = input.value.trim(); if (!n) { status.textContent = 'Enter a sweet first.'; return; } toggleFav(n); status.textContent = isFav(n) ? `${n} saved.` : `${n} removed.`; });
  quick.append(surp, saveCur, status); sug.after(quick);

  const sec = el('section', 'discovery section-wrap');
  sec.innerHTML = '<div class="discovery-heading"><span class="section-kicker">FIND YOUR NEXT FAVORITE</span><h2 id="discovery-title">A little sweet inspiration<span class="accent">.</span></h2><p>Explore 72+ popular picks, save your favorites, or tell us what you’re craving.</p></div>';
  const grid = el('div', 'discovery-grid');
  const pop = el('div', 'discovery-panel');
  pop.innerHTML = '<h3>Popular sweets</h3><p class="discovery-muted">Browse by category or expand the full library.</p>';
  const catBar = el('div', 'ss-discovery-cats'), popList = el('div', 'discovery-popular'), more = btn('Show more', 'ss-options-toggle ss-discovery-more');
  more.addEventListener('click', () => { showAll = !showAll; renderPop(); });
  pop.append(catBar, popList, more);

  function renderCats() {
    catBar.replaceChildren();
    Object.entries(LABELS).forEach(([k, l]) => {
      const c = btn(l, 'open-now-toggle ss-filter-chip');
      c.setAttribute('aria-pressed', String(cat === k));
      c.addEventListener('click', () => { cat = k; showAll = false; renderCats(); renderPop(); });
      catBar.append(c);
    });
  }
  function renderPop() {
    popList.replaceChildren();
    const fl = cat === 'all' ? sweets : sweets.filter(s => s.type === cat);
    (showAll ? fl : fl.slice(0, 8)).forEach(sw => {
      const card = el('div', 'discovery-sweet'), ch = btn('', 'discovery-sweet-pick');
      ch.append(picture(sw), el('span', '', sw.name)); ch.addEventListener('click', () => pick(sw.name));
      card.append(ch, heart(sw.name)); popList.append(card);
    });
    more.hidden = fl.length <= 8; more.textContent = showAll ? 'Show fewer' : `Show all ${fl.length} sweets`;
  }

  const fav = el('div', 'discovery-panel'); fav.innerHTML = '<h3>Your favorites</h3><p class="discovery-muted">Saved on this device.</p><h4>Sweets</h4>';
  const favList = el('div', 'discovery-favorites'), shopList = el('div', 'discovery-favorites');
  fav.append(favList, el('h4', '', 'Shops'), shopList);
  function renderFavs() {
    favList.replaceChildren(); shopList.replaceChildren();
    if (!favSweets.length) favList.append(el('p', 'discovery-empty', 'Save a sweet to find it here.'));
    favSweets.forEach(n => { const r = el('div', 'discovery-favorite'), b = btn(n, 'discovery-favorite-link'); b.addEventListener('click', () => pick(n)); r.append(b, heart(n)); favList.append(r); });
    if (!favShops.length) shopList.append(el('p', 'discovery-empty', 'Save a shop from the nearby list.'));
    favShops.forEach(s => { const r = el('div', 'discovery-favorite'), a = el('a', 'discovery-favorite-link', s.name); a.href = s.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; const x = btn('×', 'discovery-heart'); x.addEventListener('click', () => { favShops = favShops.filter(i => i.href !== s.href); save(pKey, favShops); renderFavs(); syncShops(); }); r.append(a, x); shopList.append(r); });
  }

  const cr = el('div', 'discovery-panel discovery-craving');
  cr.innerHTML = '<h3>What are you craving?</h3><p class="discovery-muted">Describe a flavor or texture to match from 72+ treats.</p><form class="discovery-craving-form"><label class="visually-hidden" for="discovery-craving-input">Craving</label><input id="discovery-craving-input" maxlength="160" required placeholder="e.g. sour chewy fruity or rich caramel"><button type="submit">Suggest a sweet</button></form>';
  const cf = cr.querySelector('form'), ci = cr.querySelector('input'), cout = el('div', 'discovery-craving-result'); cout.setAttribute('role', 'status'); cr.append(cout);
  cf.addEventListener('submit', async e => {
    e.preventDefault(); const text = ci.value.trim(); if (!text) return;
    const sb = cf.querySelector('button'); sb.disabled = true; cout.textContent = 'Finding a match…';
    let rec = null;
    try {
      const base = (window.SWEET_TREAT_API_BASE || '').trim().replace(/\/$/, '');
      const r = await fetch(`${base}/api/recommendations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ craving: text, candidates: sweets.map(s => s.name) }), signal: AbortSignal.timeout(20000) });
      if (r.ok) { const d = await r.json(); rec = sweets.find(s => s.name === d.recommendation) || null; if (rec) cout.textContent = typeof d.reason === 'string' && d.reason ? d.reason.slice(0, 240) : 'A pick matched to your craving.'; }
    } catch {}
    if (!rec) {
      const terms = norm(text).split(' ').filter(x => x.length > 2);
      rec = sweets.map(s => ({ s, sc: terms.filter(t => norm(`${s.name} ${s.tags} ${s.type}`).includes(t)).length })).sort((a, b) => b.sc - a.sc)[0].s;
      cout.textContent = `Best match for “${text}”:`;
    }
    const tb = btn(`Try ${rec.name}`, 'discovery-try'); tb.addEventListener('click', () => pick(rec.name)); cout.append(' ', tb); sb.disabled = false;
  });

  grid.append(pop, fav, cr); sec.append(grid); recent.before(sec);
  function syncShops() {
    if (!nearby) return;
    nearby.querySelectorAll('.nearby-card:not(.ss-chain-group)').forEach(card => {
      const ctr = card.querySelector('.nearby-actions'), name = card.querySelector('h4')?.textContent?.trim(), href = ctr?.querySelector('a')?.href;
      if (!ctr || !name || !href || !safeDir(href)) return;
      let b = ctr.querySelector('.discovery-save-shop');
      if (!b) { b = btn('', 'discovery-save-shop'); b.addEventListener('click', () => { favShops = favShops.some(s => s.href === href) ? favShops.filter(s => s.href !== href) : [...favShops, { name, href }]; save(pKey, favShops); renderFavs(); syncShops(); }); ctr.append(b); }
      const sv = favShops.some(s => s.href === href); b.textContent = sv ? '♥ Saved' : '♡ Save shop'; b.setAttribute('aria-pressed', String(sv));
    });
  }
  if (nearby) { new MutationObserver(syncShops).observe(nearby, { childList: true, subtree: true }); syncShops(); }
  renderCats(); renderPop(); renderFavs();
})();
