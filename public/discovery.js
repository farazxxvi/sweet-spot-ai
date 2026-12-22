(() => {
  'use strict';
  const form = document.querySelector('#search-form');
  const input = document.querySelector('#item');
  const nearby = document.querySelector('#nearby-list');
  const recent = document.querySelector('.recent');
  if (!form || !input || !recent) return;

  // A small, explicit catalog: these are suggestions, not claims of live trends.
  const sweets = [
    {name:'Oreo cookies', type:'cookie', tags:'chocolate crunchy creamy cookie', barcode:'7622201735296', photo:'762/220/173/5296/front_es.23.200.jpg'},
    {name:'Kinder Bueno', type:'chocolate', tags:'chocolate creamy crunchy hazelnut', barcode:'009800000555'},
    {name:'Reese’s Peanut Butter Cups', type:'chocolate', tags:'chocolate peanut butter creamy', barcode:'034000004409'},
    {name:'Snickers', type:'chocolate', tags:'chocolate caramel peanuts nougat', barcode:'7896423414783', photo:'789/642/341/4783/front_es.10.200.jpg'},
    {name:'M&M’s', type:'chocolate', tags:'chocolate crunchy colorful', barcode:'040000000310'},
    {name:'Kit Kat', type:'chocolate', tags:'chocolate crunchy wafer', barcode:'7891000248799', photo:'789/100/024/8799/front_es.31.200.jpg'},
    {name:'Twix', type:'chocolate', tags:'chocolate caramel crunchy cookie', barcode:'5000159559409', photo:'500/015/955/9409/front_es.48.200.jpg'},
    {name:'Skittles', type:'candy', tags:'fruity chewy colorful', barcode:'040000001607'},
    {name:'Sour Patch Kids', type:'candy', tags:'sour fruity chewy', barcode:'070462098358'},
    {name:'Haribo Goldbears', type:'candy', tags:'fruity gummy chewy', barcode:'042238302410'}
  ];
  const sweetsKey = 'sweetspot.favorite-sweets.v1';
  const shopsKey = 'sweetspot.favorite-shops.v1';
  const read = key => { try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  let favoriteSweets = read(sweetsKey).filter(x => typeof x === 'string' && x.trim() && x.length <= 150).slice(0,100);
  let favoriteShops = read(shopsKey).filter(x => x && typeof x.name === 'string' && typeof x.href === 'string' && safeDirections(x.href));
  function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
  function node(tag, className, text) { const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = text; return el; }
  function button(text, className) { const el = node('button', className, text); el.type = 'button'; return el; }
  function safeDirections(value) { try { const u = new URL(value); return u.protocol === 'https:' && u.hostname === 'www.google.com' && u.pathname === '/maps/dir/' && u.searchParams.has('destination'); } catch { return false; } }
  function pick(name, submit = false) {
    input.value = name; suggestions.hidden = true; input.setAttribute('aria-expanded', 'false');
    if (submit) { form.requestSubmit(); } else { input.focus(); }
  }
  const photoCache = new Map();
  function normalize(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  function photoFor(sweet) {
    if (sweet.photo) return Promise.resolve(`https://images.openfoodfacts.org/images/products/${sweet.photo}`);
    if (!sweet.barcode) return Promise.resolve(null);
    if (photoCache.has(sweet.name)) return photoCache.get(sweet.name);
    // Product-by-barcode lookups avoid the much stricter search endpoint quota.
    const pending = fetch(`https://world.openfoodfacts.org/api/v2/product/${sweet.barcode}.json?fields=image_front_small_url,image_front_url`, {signal:AbortSignal.timeout(8000),credentials:'omit'}).then(r => r.ok ? r.json() : null).then(data => {
      try { const url = new URL(data?.product?.image_front_small_url || data?.product?.image_front_url); return url.protocol === 'https:' && url.hostname === 'images.openfoodfacts.org' ? url.href : null; } catch { return null; }
    }).catch(() => null);
    photoCache.set(sweet.name, pending); return pending;
  }
  function picture(sweet) {
    const frame = node('span', `discovery-picture discovery-picture--${sweet.type}`);
    const fallback = node('span', 'discovery-picture-icon', sweet.type === 'cookie' ? '◉' : sweet.type === 'chocolate' ? '▦' : '◆');
    fallback.setAttribute('aria-hidden','true'); frame.append(fallback);
    const load = () => photoFor(sweet).then(url => {
      if (!url || !frame.isConnected) return;
      const img = node('img'); img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => img.remove(), {once:true}); img.src = url; frame.append(img);
    });
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { observer.disconnect(); load(); } }, {rootMargin:'100px'});
      observer.observe(frame);
    } else load();
    return frame;
  }
  function savedSweet(name) { return favoriteSweets.some(x=>normalize(x)===normalize(name)); }
  function toggleSweet(name) {
    favoriteSweets = savedSweet(name) ? favoriteSweets.filter(x => normalize(x) !== normalize(name)) : [...favoriteSweets,name].slice(-100);
    save(sweetsKey,favoriteSweets); renderFavorites(); renderPopular(); renderSuggestions();
  }
  function heartSweet(name) {
    const isSaved = savedSweet(name);
    const btn = button(isSaved ? '♥' : '♡','discovery-heart');
    btn.setAttribute('aria-label',`${isSaved ? 'Remove' : 'Save'} ${name} ${isSaved ? 'from' : 'to'} favorites`);
    btn.setAttribute('aria-pressed',String(isSaved));
    btn.addEventListener('click',() => toggleSweet(name)); return btn;
  }
  const suggestions = node('div','discovery-suggestions'); suggestions.id='sweet-suggestions'; suggestions.hidden=true;
  suggestions.setAttribute('aria-label','Suggested sweets'); suggestions.setAttribute('role','listbox'); form.after(suggestions);
  input.setAttribute('role','combobox'); input.setAttribute('aria-haspopup','listbox'); input.setAttribute('autocomplete','off'); input.setAttribute('aria-autocomplete','list'); input.setAttribute('aria-controls',suggestions.id); input.setAttribute('aria-expanded','false');
  function renderSuggestions() {
    const query = normalize(input.value);
    const items = query ? sweets.filter(s => normalize(s.name).includes(query)).slice(0,6) : [];
    suggestions.replaceChildren();
    if (!items.length || document.activeElement !== input) { suggestions.hidden=true; input.setAttribute('aria-expanded','false'); return; }
    items.forEach(sweet => {
      const row = button('', 'discovery-suggestion'); row.setAttribute('role','option'); row.append(picture(sweet),node('span','',sweet.name));
      row.addEventListener('mousedown',event => event.preventDefault());
      row.addEventListener('click',() => pick(sweet.name)); suggestions.append(row);
    });
    suggestions.hidden=false; input.setAttribute('aria-expanded','true');
  }
  input.addEventListener('input',renderSuggestions);
  input.addEventListener('focus',renderSuggestions);
  input.addEventListener('keydown',event => {
    if (event.key === 'Escape') { suggestions.hidden=true; input.setAttribute('aria-expanded','false'); }
    if (event.key === 'ArrowDown' && !suggestions.hidden) { event.preventDefault(); suggestions.querySelector('button')?.focus(); }
  });
  suggestions.addEventListener('keydown',event => {
    const buttons=[...suggestions.querySelectorAll('button')], index=buttons.indexOf(document.activeElement);
    if (event.key === 'Escape') { suggestions.hidden=true; input.setAttribute('aria-expanded','false'); input.focus(); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); buttons[(index+(event.key === 'ArrowDown' ? 1 : -1)+buttons.length)%buttons.length]?.focus(); }
  });
  document.addEventListener('click',event => { if (!suggestions.contains(event.target) && event.target !== input) { suggestions.hidden=true; input.setAttribute('aria-expanded','false'); } });
  const quick = node('div','discovery-quick');
  const surprise=button('Surprise me','discovery-quick-button');
  surprise.addEventListener('click',() => { const choices=sweets.filter(s => s.name !== input.value); const sweet=choices[Math.floor(Math.random()*choices.length)]; pick(sweet.name); surpriseStatus.textContent=`Try ${sweet.name}. Press Find nearby prices to look nearby.`; });
  const favoriteCurrent=button('♡ Save this sweet','discovery-quick-button');
  favoriteCurrent.addEventListener('click',() => {
    const name=input.value.trim();
    if (!name) { surpriseStatus.textContent='Enter a sweet to save it.'; return; }
    toggleSweet(name); surpriseStatus.textContent=savedSweet(name) ? `${name} saved.` : `${name} removed from favorites.`;
  });
  const surpriseStatus=node('span','discovery-quick-status'); surpriseStatus.setAttribute('role','status');
  quick.append(surprise,favoriteCurrent,surpriseStatus); suggestions.after(quick);

  const section=node('section','discovery section-wrap'); section.setAttribute('aria-labelledby','discovery-title');
  section.innerHTML='<div class="discovery-heading"><span class="section-kicker">FIND YOUR NEXT FAVORITE</span><h2 id="discovery-title">A little sweet inspiration<span class="accent">.</span></h2><p>Explore popular picks, save your favorites, or tell us what you’re craving.</p></div>';
  const grid=node('div','discovery-grid');
  const popular=node('div','discovery-panel');
  popular.innerHTML='<h3>Trending Sweets </h3><p class="discovery-muted">A hand-picked selection, not a live trends chart. Photos from <a href="https://world.openfoodfacts.org/" target="_blank" rel="noopener noreferrer">Open Food Facts</a>.</p>';
  const popularList=node('div','discovery-popular'); popular.append(popularList);
  const credits=node('details','discovery-credit');
  const creditHeading=node('summary','','Photo credits'); credits.append(creditHeading);
  const creditText=node('p','','Product photos are from Open Food Facts contributors under CC BY-SA. See each product for image authors and details: ');
  sweets.forEach((sweet,index) => {
    if (index) creditText.append(', ');
    const link=node('a','',sweet.name); link.href=`https://world.openfoodfacts.org/product/${sweet.barcode}`; link.target='_blank'; link.rel='noopener noreferrer'; creditText.append(link);
  });
  const license=node('a','','CC BY-SA license'); license.href='https://creativecommons.org/licenses/by-sa/3.0/'; license.target='_blank'; license.rel='noopener noreferrer'; creditText.append('. ',license,'.'); credits.append(creditText); popular.append(credits);
  function renderPopular() {
    popularList.replaceChildren();
    sweets.slice(0,6).forEach(sweet => {
      const card=node('div','discovery-sweet');
      const choose=button('','discovery-sweet-pick'); choose.append(picture(sweet),node('span','',sweet.name));
      choose.addEventListener('click',() => pick(sweet.name)); card.append(choose,heartSweet(sweet.name)); popularList.append(card);
    });
  }
  const favorites=node('div','discovery-panel');
  favorites.innerHTML='<h3>Your favorites</h3><p class="discovery-muted">Saved on this device.</p><h4>Sweets</h4>';
  const favoriteList=node('div','discovery-favorites'); favorites.append(favoriteList,node('h4','','Shops'));
  const shopList=node('div','discovery-favorites'); favorites.append(shopList);
  function renderFavorites() {
    favoriteList.replaceChildren(); shopList.replaceChildren();
    if (!favoriteSweets.length) favoriteList.append(node('p','discovery-empty','Save a sweet to find it here.'));
    favoriteSweets.forEach(name => { const row=node('div','discovery-favorite'); const choose=button(name,'discovery-favorite-link'); choose.addEventListener('click',()=>pick(name)); row.append(choose,heartSweet(name)); favoriteList.append(row); });
    if (!favoriteShops.length) shopList.append(node('p','discovery-empty','Save a shop from the nearby list.'));
    favoriteShops.forEach(shop => {
      const row=node('div','discovery-favorite'); const a=node('a','discovery-favorite-link',shop.name); a.href=shop.href; a.target='_blank'; a.rel='noopener noreferrer';
      const remove=button('×','discovery-heart'); remove.setAttribute('aria-label',`Remove ${shop.name} from favorites`);
      remove.addEventListener('click',()=>{favoriteShops=favoriteShops.filter(x=>x.href!==shop.href);save(shopsKey,favoriteShops);renderFavorites();updateShopButtons();});
      row.append(a,remove); shopList.append(row);
    });
  }
  const craving=node('div','discovery-panel discovery-craving');
  craving.innerHTML='<h3>What are you craving?</h3><p class="discovery-muted">Describe a flavor or texture for an AI suggestion from our sweet catalog (cookies, chocolate, and candy).</p><form class="discovery-craving-form"><label class="visually-hidden" for="discovery-craving-input">Describe what you are craving</label><input id="discovery-craving-input" maxlength="160" required placeholder="e.g. something sour and fruity"><button type="submit">Suggest a sweet</button></form>';
  const cravingForm=craving.querySelector('form'); const cravingInput=craving.querySelector('input');
  const cravingResult=node('div','discovery-craving-result'); cravingResult.setAttribute('role','status'); craving.append(cravingResult);
  cravingForm.addEventListener('submit',async event => {
    event.preventDefault(); const text=cravingInput.value.trim(); if (!text) return;
    const submit=cravingForm.querySelector('button'); submit.disabled=true; cravingResult.textContent='Finding a suggestion…';
    let recommendation,reason;
    try {
      const base=(window.SWEET_TREAT_API_BASE || '').trim().replace(/\/$/,'');
      const response=await fetch(`${base}/api/recommendations`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({craving:text,candidates:sweets.map(s=>s.name)}),signal:AbortSignal.timeout(30000)});
      if (!response.ok) throw new Error('Suggestion unavailable');
      const data=await response.json(); recommendation=sweets.find(s=>s.name===data.recommendation);
      if (!recommendation) throw new Error('Invalid suggestion');
      reason=typeof data.reason === 'string' ? data.reason.slice(0,240) : '';
      cravingResult.textContent=reason || 'Here is a suggestion for you.';
    } catch {
      const terms=normalize(text).split(' ').filter(x=>x.length>2);
      const ranked=sweets.map(s=>({sweet:s,score:terms.filter(t=>normalize(`${s.name} ${s.tags}`).includes(t)).length})).sort((a,b)=>b.score-a.score);
      recommendation=ranked[0].sweet; cravingResult.textContent='AI suggestions are unavailable right now. Here is a simple suggestion from our list.';
    }
    const pickButton=button(`Try ${recommendation.name}`,'discovery-try'); pickButton.addEventListener('click',()=>pick(recommendation.name)); cravingResult.append(' ',pickButton); submit.disabled=false;
  });
  grid.append(popular,favorites,craving); section.append(grid); recent.before(section);
  function updateShopButtons() {
    if (!nearby) return;
    nearby.querySelectorAll('.nearby-card').forEach(card=>{
      const controls=card.querySelector('.nearby-actions'), name=card.querySelector('h4')?.textContent?.trim();
      const href=controls?.querySelector('a')?.href;
      if (!controls || !name || !href || !safeDirections(href)) return;
      let btn=controls.querySelector('.discovery-save-shop');
      if (!btn) {
        btn=button('','discovery-save-shop');
        btn.addEventListener('click',()=>{
          const found=favoriteShops.some(s=>s.href===href);
          favoriteShops=found ? favoriteShops.filter(s=>s.href!==href) : [...favoriteShops,{name,href}];
          save(shopsKey,favoriteShops); renderFavorites(); updateShopButtons();
        });
        controls.append(btn);
      }
      const saved=favoriteShops.some(s=>s.href===href); const text=saved ? '♥ Saved' : '♡ Save shop';
      if (btn.textContent!==text) btn.textContent=text;
      btn.setAttribute('aria-pressed',String(saved)); btn.setAttribute('aria-label',`${saved ? 'Remove' : 'Save'} ${name} ${saved ? 'from' : 'to'} favorites`);
    });
  }
  if (nearby) { new MutationObserver(updateShopButtons).observe(nearby,{childList:true,subtree:true}); updateShopButtons(); }
  renderPopular(); renderFavorites();
})();

/* sweet-spot-v2-off-image */
