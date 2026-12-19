(() => {
  const form = document.querySelector('#nutrition-form');
  const query = document.querySelector('#nutrition-query');
  const submit = document.querySelector('#nutrition-submit');
  const status = document.querySelector('#nutrition-status');
  const results = document.querySelector('#nutrition-results');
  const apiBase = (window.SWEET_TREAT_API_BASE || '').trim().replace(/\/$/, '');
  function addText(parent, tag, className, text) { const el = document.createElement(tag); if (className) el.className = className; el.textContent = text; parent.append(el); return el; }
  function addCard(parent, food, label) {
    const card = document.createElement('article'); card.className = 'nutrition-card';
    addText(card, 'p', 'nutrition-label', label);
    addText(card, 'h3', '', food.name);
    if (food.brand) addText(card, 'p', 'nutrition-brand', food.brand);
    addText(card, 'p', 'nutrition-value', `${Number(food.caloriesPer100g).toLocaleString(undefined,{maximumFractionDigits:1})} calories`);
    addText(card, 'p', 'nutrition-measure', 'per 100 g');
    try { const url = new URL(food.sourceUrl); const label = url.hostname === 'fdc.nal.usda.gov' ? 'View USDA source' : url.hostname === 'world.openfoodfacts.org' ? 'View Open Food Facts source' : ''; if (url.protocol === 'https:' && label) { const a=addText(card,'a','nutrition-source',label); a.href=url.href; a.target='_blank'; a.rel='noopener noreferrer'; } } catch {}
    parent.append(card);
  }
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (!form.reportValidity()) return;
    status.hidden = false;
    const item = query.value.trim(); if (!item) { status.textContent='Enter a treat to look up.'; return; }
    results.replaceChildren(); submit.disabled = true; status.textContent = 'Looking up nutrition data…';
    try {
      if (!apiBase && location.hostname.endsWith('github.io')) throw new Error('The hosted service is not connected yet.');
      const response = await fetch(`${apiBase}/api/nutrition`, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({item})});
      let data; try { data = await response.json(); } catch { throw new Error('The nutrition service returned an unexpected response.'); }
      if (!response.ok) throw new Error(data.error || data.warnings?.[0] || 'Nutrition data is unavailable.');
      if (!data.match) { status.textContent = data.warnings?.[0] || 'No matching food was found.'; return; }
      status.textContent = 'Possible match found. Check the product name and label.';
      const grid = document.createElement('div'); grid.className='nutrition-grid';
      addCard(grid,data.match,'POSSIBLE MATCH');
      for (const food of data.alternatives || []) addCard(grid,food,'LOWER-CALORIE OPTION');
      results.append(grid);
      for (const warning of data.warnings || []) addText(results,'p','nutrition-warning',warning);
    } catch (error) { status.textContent = error.message || 'Nutrition data is temporarily unavailable.'; }
    finally { submit.disabled = false; }
  });
})();
