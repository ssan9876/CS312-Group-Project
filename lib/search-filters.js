// Parses search, filter, and sort query params. Values not in config/options.js
// are dropped, so db/queries.js can trust them.
const options = require('../config/options');

const MAX_QUERY_LENGTH = 100;

// ?a=1&a=2 arrives as an array; keep the first.
function single(value) {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' ? first.trim() : '';
}

// The matching allowed value (case-insensitive), or ''.
function oneOf(value, allowed) {
  const wanted = single(value).toLowerCase();
  return allowed.find((item) => item.toLowerCase() === wanted) || '';
}

function parseSearchFilters(query = {}) {
  const minRating = Number(single(query.minRating));
  return {
    q: single(query.q).slice(0, MAX_QUERY_LENGTH),
    cuisine: oneOf(query.cuisine, options.CUISINES),
    dietary: oneOf(query.dietary, options.DIETARY_TAGS),
    mealType: oneOf(query.mealType, options.MEAL_TYPES),
    cookTime: oneOf(query.cookTime, options.COOK_TIME_RANGES.map((range) => range.value)),
    difficulty: oneOf(query.difficulty, options.DIFFICULTIES),
    minRating: Number.isInteger(minRating) && minRating >= 1 && minRating <= 5 ? minRating : null,
  };
}

// Unknown values fall back to the first option.
function parseSort(value) {
  const values = options.SORT_OPTIONS.map((option) => option.value);
  return oneOf(value, values) || values[0];
}

function cookTimeRange(value) {
  return options.COOK_TIME_RANGES.find((range) => range.value === value) || null;
}

// Active filters as { label, value } for the results summary.
function describeFilters(filters) {
  const active = [];
  if (filters.cuisine) active.push({ label: 'Cuisine', value: filters.cuisine });
  if (filters.dietary) active.push({ label: 'Dietary', value: filters.dietary });
  if (filters.mealType) active.push({ label: 'Meal type', value: filters.mealType });
  if (filters.cookTime) active.push({ label: 'Cook time', value: cookTimeRange(filters.cookTime).label });
  if (filters.difficulty) active.push({ label: 'Difficulty', value: filters.difficulty });
  if (filters.minRating) active.push({ label: 'Rating', value: `${filters.minRating}+ stars` });
  return active;
}

function searchWords(q) {
  return q.toLowerCase().split(/\s+/).filter(Boolean);
}

module.exports = {
  MAX_QUERY_LENGTH,
  parseSearchFilters,
  parseSort,
  describeFilters,
  cookTimeRange,
  searchWords,
};
