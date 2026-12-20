// FoodData Central's search values are standardized to a 100-unit basis.
// Only gram-based entries are used here; 100 mL is not treated as 100 g.
const API = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const OPEN_FOOD_FACTS = 'https://search.openfoodfacts.org/search';
const ALTERNATIVES = ['strawberries raw', 'apples raw with skin', 'grapes raw'];
const CAVEAT = 'Calories are only one part of nutrition. Compare portions, ingredients, allergies and dietary needs; lower calories do not automatically mean healthier.';

function rawTokens(value) {
  return value.toLowerCase().replace(/['’]/g, '').match(/[a-z0-9]+/g) || [];
}

function tokens(value) {
  return rawTokens(value).map(word => {
    if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
    if (word.length > 3 && word.endsWith('s') && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
    return word;
  });
}

// A one-word food search is ambiguous: "banana pudding" or "banana flavored"
// is not the same food as a banana. Only accept a plain or raw name, or a
// branded product where the brand itself is what the user searched for.
function closeSingleWordMatch(query, name, brand = '') {
  const words = tokens(query);
  if (words.length !== 1) return true;
  const nameWords = tokens(name);
  if (nameWords.every(word => word === words[0] || word === 'raw') && nameWords.includes(words[0])) return true;
  return tokens(brand).join(' ') === words[0] && !/\bflavou?r(?:ed)?\b/i.test(name);
}

function matchScore(match, query) {
  const queryWords = new Set(tokens(query));
  const extras = tokens(match.name).filter(word => !queryWords.has(word));
  return (extras.includes('raw') ? 10 : 0) - extras.filter(word => word !== 'raw').length * 5;
}

function resultFromFood(food, query, { alternative = false } = {}) {
  if (!Number.isSafeInteger(food?.fdcId) || food.fdcId <= 0 || typeof food.description !== 'string') return null;
  // The returned name is shown so the shopper can verify the match themselves.
  const searchWords = tokens(query).filter(word => word.length > 1);
  const descriptionWords = new Set(tokens(`${food.description} ${food.brandName || ''} ${food.brandOwner || ''}`));
  if (!searchWords.length || !searchWords.every(word => descriptionWords.has(word))) return null;
  if (!closeSingleWordMatch(query, food.description, food.brandName || food.brandOwner || '')) return null;
  if (food.dataType === 'Branded' && !['g', 'grm'].includes(String(food.servingSizeUnit || '').toLowerCase())) return null;
  if (!['Branded', 'Foundation', 'SR Legacy', 'Survey (FNDDS)'].includes(food.dataType)) return null;
  const nutrients = Array.isArray(food.foodNutrients) ? food.foodNutrients : [];
  let energy;
  for (const id of [1008, 2047, 2048]) {
    energy = nutrients.find(n => Number(n.nutrientId) === id && String(n.unitName).toUpperCase() === 'KCAL' && typeof n.value === 'number' && Number.isFinite(n.value) && n.value >= 0 && n.value <= 900);
    if (energy) break;
  }
  if (!energy) return null;
  return {
    name: food.description,
    brand: typeof food.brandName === 'string' ? food.brandName : null,
    caloriesPer100g: energy.value,
    dataType: food.dataType,
    sourceUrl: `https://fdc.nal.usda.gov/food-details/${food.fdcId}/nutrients`,
    kind: alternative ? 'alternative' : 'possible_match'
  };
}

function openFoodFactsMatch(product, query) {
  const code = String(product?.code || '');
  const name = product?.product_name;
  const brands = Array.isArray(product?.brands) ? product.brands.map(brand => String(brand).replace(/^[a-z]{2}:/, '')).join(', ') : '';
  const calories = product?.nutriments?.['energy-kcal_100g'];
  if (!/^\d{8,14}$/.test(code) || typeof name !== 'string' || !name.trim()) return null;
  if (product.nutrition_data_per !== '100g' || /(?:\d\s*(?:ml|cl|lit(?:er|re)s?|fl\s*oz))\b/i.test(String(product.quantity || ''))) return null;
  if (typeof calories !== 'number' || !Number.isFinite(calories) || calories < 0 || calories > 900) return null;
  const queryWords = tokens(query);
  const nameWords = new Set(tokens(`${name} ${brands}`));
  if (!queryWords.length || !queryWords.every(word => nameWords.has(word))) return null;
  if (!closeSingleWordMatch(query, name, brands)) return null;
  return { name: name.trim(), brand: brands || null, caloriesPer100g: calories,
    dataType: 'Open Food Facts', sourceUrl: `https://world.openfoodfacts.org/product/${code}`, kind: 'possible_match' };
}

/**
 * Returns {status, query, match, alternatives, warnings}.
 * options.fetchImpl and options.apiKey permit offline tests; production uses
 * global fetch and the server-only FDC_API_KEY environment variable.
 */
export async function findNutrition(query, options = {}) {
  if (typeof query !== 'string' || !query.trim() || query.trim().length > 120) {
    return { status: 'invalid', query: '', match: null, alternatives: [], warnings: ['Enter a food name of up to 120 characters.', CAVEAT] };
  }
  query = query.trim();
  const apiKey = options.apiKey ?? process.env.FDC_API_KEY ?? 'DEMO_KEY';
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  async function search(term, alternative = false, generic = false) {
    const url = new URL(API);
    url.searchParams.set('api_key', apiKey);
    url.searchParams.set('query', term);
    url.searchParams.set('pageSize', '25');
    if (alternative || generic) {
      url.searchParams.append('dataType', 'Foundation');
      url.searchParams.append('dataType', 'SR Legacy');
    }
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(12000), headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('FoodData Central request failed');
    const data = await response.json();
    if (!Array.isArray(data.foods)) throw new Error('Invalid FoodData Central response');
    const matches = data.foods.map(food => resultFromFood(food, term, { alternative })).filter(Boolean);
    return matches.sort((a, b) => matchScore(b, term) - matchScore(a, term))[0] || null;
  }

  let match = null;
  let usdaAvailable = Boolean(apiKey);
  if (apiKey) {
    try {
      // USDA often ranks branded products first. Ask for generic foods first
      // for simple food names, then fall back to the full catalog if needed.
      if (tokens(query).length === 1) match = await search(query, false, true);
      if (!match) match = await search(query);
    }
    catch { usdaAvailable = false; }
  }
  if (match) {
    const results = await Promise.allSettled(ALTERNATIVES.map(term => search(term, true)));
    const alternatives = results.flatMap(result => result.status === 'fulfilled' && result.value && result.value.caloriesPer100g < match.caloriesPer100g ? [result.value] : []);
    const warnings = ['This is a possible database match; check the name and product label. Values are per 100 g, not per package or serving.', CAVEAT];
    if (results.some(result => result.status === 'rejected')) warnings.push('Some comparison foods are temporarily unavailable.');
    if (!alternatives.length) warnings.push('No lower-calorie comparisons were available for this match.');
    return { status: 'ok', query, match, alternatives, warnings };
  }
  let openFoodFactsAvailable = false;
  try {
    const url = new URL(OPEN_FOOD_FACTS);
    url.searchParams.set('q', rawTokens(query).join(' '));
    url.searchParams.set('page_size', '25');
    url.searchParams.set('fields', 'code,product_name,brands,nutriments,quantity,nutrition_data_per');
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(15000), headers: { Accept: 'application/json', 'User-Agent': 'SweetSpotAI/1.0 (https://github.com/farazxxvi/sweet-spot-ai)' } });
    if (!response.ok) throw new Error('Open Food Facts search failed');
    const data = await response.json();
    if (!Array.isArray(data.hits)) throw new Error('Invalid Open Food Facts response');
    openFoodFactsAvailable = true;
    match = data.hits.map(food => openFoodFactsMatch(food, query)).find(Boolean) || null;
    if (match) return { status: 'ok', query, match, alternatives: [], warnings: [
      'This is a possible Open Food Facts match from a community database; check the product name and label. Values are per 100 g, not per serving.',
      CAVEAT, 'Lower-calorie comparisons are unavailable for this result.'
    ] };
  } catch { /* Both services may be temporarily unavailable. */ }
  if (usdaAvailable || openFoodFactsAvailable) return { status: 'not_found', query, match: null, alternatives: [], warnings: ['No sufficiently close food with calories per 100 g was found. Try the exact product name.', CAVEAT] };
  return { status: 'unavailable', query, match: null, alternatives: [], warnings: ['Nutrition data is temporarily unavailable. Please try again later.', CAVEAT] };
}
