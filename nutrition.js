// FoodData Central's search values are standardized to a 100-unit basis.
// Only gram-based entries are used here; 100 mL is not treated as 100 g.
const API = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const ALTERNATIVES = ['strawberries raw', 'apples raw with skin', 'grapes raw'];
const CAVEAT = 'Calories are only one part of nutrition. Compare portions, ingredients, allergies and dietary needs; lower calories do not automatically mean healthier.';

function tokens(value) {
  return value.toLowerCase().replace(/['’]/g, '').match(/[a-z0-9]+/g) || [];
}

function resultFromFood(food, query, { alternative = false } = {}) {
  if (!Number.isSafeInteger(food?.fdcId) || food.fdcId <= 0 || typeof food.description !== 'string') return null;
  // The returned name is shown so the shopper can verify the match themselves.
  const searchWords = tokens(query).filter(word => word.length > 1);
  const descriptionWords = new Set(tokens(`${food.description} ${food.brandName || ''} ${food.brandOwner || ''}`));
  if (!searchWords.length || !searchWords.every(word => descriptionWords.has(word))) return null;
  if (food.dataType === 'Branded' && String(food.servingSizeUnit || '').toLowerCase() !== 'g') return null;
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
  if (!apiKey) return { status: 'unavailable', query, match: null, alternatives: [], warnings: ['Nutrition search is not configured yet.', CAVEAT] };

  async function search(term, alternative = false) {
    const url = new URL(API);
    url.searchParams.set('api_key', apiKey);
    url.searchParams.set('query', term);
    url.searchParams.set('pageSize', '25');
    if (alternative) {
      url.searchParams.append('dataType', 'Foundation');
      url.searchParams.append('dataType', 'SR Legacy');
    }
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(20000), headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('FoodData Central request failed');
    const data = await response.json();
    if (!Array.isArray(data.foods)) throw new Error('Invalid FoodData Central response');
    return data.foods.map(food => resultFromFood(food, term, { alternative })).find(Boolean) || null;
  }

  try {
    const match = await search(query);
    if (!match) return { status: 'not_found', query, match: null, alternatives: [], warnings: ['No sufficiently close food with calories per 100 g was found. Try the exact product name.', CAVEAT] };
    const results = await Promise.allSettled(ALTERNATIVES.map(term => search(term, true)));
    const alternatives = results.flatMap(result => result.status === 'fulfilled' && result.value && result.value.caloriesPer100g < match.caloriesPer100g ? [result.value] : []);
    const warnings = ['This is a possible database match; check the name and product label. Values are per 100 g, not per package or serving.', CAVEAT];
    if (results.some(result => result.status === 'rejected')) warnings.push('Some comparison foods are temporarily unavailable.');
    if (!alternatives.length) warnings.push('No lower-calorie comparisons were available for this match.');
    return { status: 'ok', query, match, alternatives, warnings };
  } catch {
    return { status: 'unavailable', query, match: null, alternatives: [], warnings: ['Nutrition data is temporarily unavailable. Please try again later.', CAVEAT] };
  }
}
