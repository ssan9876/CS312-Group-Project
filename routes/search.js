const router = require('express').Router();
const queries = require('../db/queries');
const options = require('../config/options');
const { MAX_QUERY_LENGTH, parseSearchFilters, parseSort, describeFilters } = require('../lib/search-filters');

router.get('/search', async (req, res) => {
  const filters = parseSearchFilters(req.query);
  const sort = parseSort(req.query.sort);
  const recipes = await queries.searchRecipes(filters, sort);
  res.render('results', {
    title: filters.q ? `Results for "${filters.q}"` : 'Search results',
    recipes,
    options,
    query: filters,
    sort,
    activeFilters: describeFilters(filters),
  });
});

// Autocomplete for public/js/search.js.
router.get('/api/suggest', async (req, res) => {
  const term = (typeof req.query.q === 'string' ? req.query.q : '').trim().slice(0, MAX_QUERY_LENGTH);
  res.json(term.length < 2 ? [] : await queries.getSuggestions(term));
});

module.exports = router;
