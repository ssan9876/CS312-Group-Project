// All database access. Pass user input as parameters ($1, $2), never by
// building SQL strings.
const pool = require('./pool');
const { cookTimeRange, searchWords } = require('../lib/search-filters');

// Recipe columns in the camelCase the views use. Needs RECIPE_FROM.
// AVG and COUNT are cast because pg returns them as strings.
const RECIPE_COLUMNS = `
  r.id,
  r.user_id AS "userID",
  u.username,
  r.title,
  r.cuisine,
  r.meal_type AS "mealType",
  r.dietary_tags AS "dietaryTags",
  r.cook_time_minutes AS "cookTimeMinutes",
  r.difficulty,
  r.photo_url AS "photoUrl",
  r.ingredients,
  r.instructions,
  r.created_at AS "createdAt",
  COALESCE(rs.average_rating, 0)::float8 AS "averageRating",
  COALESCE(rs.review_count, 0)::int AS "reviewCount"`;

const RECIPE_FROM = `
  FROM recipes r
  JOIN users u ON u.id = r.user_id
  LEFT JOIN (
    SELECT recipe_id, AVG(stars) AS average_rating, COUNT(*) AS review_count
    FROM ratings
    GROUP BY recipe_id
  ) rs ON rs.recipe_id = r.id`;

// ORDER BY for each SORT_OPTIONS value; the raw ?sort= never reaches SQL.
// r.id breaks ties so the order is stable.
const SORT_SQL = {
  newest: 'r.created_at DESC, r.id DESC',
  rating: '"averageRating" DESC, "reviewCount" DESC, r.id DESC',
  quickest: 'r.cook_time_minutes ASC, r.id DESC',
  title: 'r.title ASC, r.id ASC',
};

// The text a search word can match.
const SEARCH_TEXT = `concat_ws(' ', r.title, r.cuisine, r.meal_type,
  array_to_string(r.dietary_tags, ' '), array_to_string(r.ingredients, ' '))`;

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeLike(text) {
  return text.replace(/[\\%_]/g, '\\$&');
}

// `filters` and `sort` come from parseSearchFilters() and parseSort(), so every
// value is already validated. Empty or null means "any".
async function searchRecipes(filters = {}, sort = 'newest') {
  const conditions = [];
  const params = [];
  // Adds a value and returns its placeholder, like $3.
  const param = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  // Each word must start a word in the recipe: "egg" matches "eggs", not "veggie".
  searchWords(filters.q || '').forEach((word) => {
    conditions.push(`${SEARCH_TEXT} ~* ${param(`(^|[^[:alnum:]])${escapeRegex(word)}`)}`);
  });

  if (filters.cuisine) conditions.push(`r.cuisine = ${param(filters.cuisine)}`);
  if (filters.dietary) conditions.push(`${param(filters.dietary)} = ANY(r.dietary_tags)`);
  if (filters.mealType) conditions.push(`r.meal_type = ${param(filters.mealType)}`);
  if (filters.difficulty) conditions.push(`r.difficulty = ${param(filters.difficulty)}`);

  // min inclusive, max exclusive.
  const range = cookTimeRange(filters.cookTime);
  if (range) {
    conditions.push(`r.cook_time_minutes >= ${param(range.min)}`);
    if (range.max !== null) conditions.push(`r.cook_time_minutes < ${param(range.max)}`);
  }

  // Unrated recipes never pass a minimum rating.
  if (filters.minRating) conditions.push(`rs.average_rating >= ${param(filters.minRating)}`);

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderBy = SORT_SQL[sort] || SORT_SQL.newest;
  const { rows } = await pool.query(`SELECT ${RECIPE_COLUMNS} ${RECIPE_FROM} ${where} ORDER BY ${orderBy}`, params);
  return rows;
}

// Up to 8 { text, type: 'Recipe' } for the header search dropdown: titles of
// recipes whose title or ingredients contain the typed text.
async function getSuggestions(term) {
  const trimmed = term ? term.trim() : '';
  if (!trimmed) return [];

  const { rows } = await pool.query(
    `SELECT DISTINCT r.title AS text, 'Recipe'::text AS type
     FROM recipes r
     WHERE r.title ILIKE $1
        OR EXISTS (SELECT 1 FROM unnest(r.ingredients) AS ing WHERE ing ILIKE $1)
     ORDER BY text
     LIMIT 8`,
    [`%${escapeLike(trimmed)}%`],
  );
  return rows;
}

async function getFeaturedRecipes() {
  const { rows } = await pool.query(
    `SELECT ${RECIPE_COLUMNS}
    ${RECIPE_FROM}
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT 4`
  );
  return rows;
}

async function getRecipeById(id) {
  const { rows } = await pool.query(
    `SELECT ${RECIPE_COLUMNS}
     ${RECIPE_FROM}
     WHERE r.id = $1`,
    [id],
  );

  return rows[0];
}

// Comments and replies on a recipe, oldest first.
async function getRecipeComments(recipeId) {
  const { rows } = await pool.query(
    `SELECT
       c.id,
       c.recipe_id AS "recipeId",
       c.parent_comment_id AS "parentCommentId",
       c.body,
       c.created_at AS "createdAt",
       u.username,
       u.first_name AS "firstName",
       u.last_name AS "lastName"
     FROM comments c
     JOIN users u ON u.id = c.user_id
     WHERE c.recipe_id = $1
     ORDER BY c.created_at ASC, c.id ASC`,
    [recipeId],
  );

  return rows;
}

// Adds the user's rating, or replaces their earlier one.
async function submitRating({ recipeId, userId, stars }) {
  const { rows } = await pool.query(
    `INSERT INTO ratings (recipe_id, user_id, stars)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id, recipe_id)
     DO UPDATE SET
       stars = EXCLUDED.stars,
       created_at = now()
     RETURNING stars`,
    [recipeId, userId, stars],
  );

  return rows[0];
}

// The user's stars for this recipe, or null.
async function getUserRecipeRating(recipeId, userId) {
  const { rows } = await pool.query(
    `SELECT stars
     FROM ratings
     WHERE recipe_id = $1 AND user_id = $2`,
    [recipeId, userId],
  );

  return rows[0]?.stars ?? null;
}

// Returns { id }, or undefined when the parent comment is not on this recipe.
async function createRecipeComment({ recipeId, userId, parentCommentId, body }) {
  const { rows } = await pool.query(
    `INSERT INTO comments (recipe_id, user_id, parent_comment_id, body)
     SELECT $1, $2, $3, $4
     WHERE $3::integer IS NULL
        OR EXISTS (
          SELECT 1
          FROM comments
          WHERE id = $3
            AND recipe_id = $1
        )
     RETURNING id`,
    [recipeId, userId, parentCommentId, body],
  );

  return rows[0];
}

// ---- Accounts (used by routes/auth.js) ----

// Returns { id, username }. A duplicate username or email throws pg error 23505.
async function createUser({ username, email, passwordHash, firstName, lastName }) {
  const { rows } = await pool.query(
    `INSERT INTO users (username, email, password_hash, first_name, last_name)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, username`,
    [username, email, passwordHash, firstName, lastName],
  );
  return rows[0];
}

// The only query that returns the password hash.
async function getUserForLogin(username) {
  const { rows } = await pool.query(
    'SELECT id, username, password_hash AS "passwordHash" FROM users WHERE username = $1',
    [username],
  );
  return rows[0];
}

// ---- Profile page (used by routes/profile.js) ----

async function getUserByUsername(username) {
  const { rows } = await pool.query(
    `SELECT id, username, first_name AS "firstName", last_name AS "lastName", bio, created_at AS "createdAt"
     FROM users
     WHERE username = $1`,
    [username],
  );
  return rows[0];
}

async function getUserRecipes(username) {
  const { rows } = await pool.query(
    `SELECT ${RECIPE_COLUMNS} ${RECIPE_FROM} WHERE u.username = $1 ORDER BY r.created_at DESC, r.id DESC`,
    [username],
  );
  return rows;
}

// The user's comments and replies, newest first.
async function getUserComments(username) {
  const { rows } = await pool.query(
    `SELECT c.id, c.recipe_id AS "recipeId", r.title AS "recipeTitle", u.username,
            u.first_name AS "firstName", u.last_name AS "lastName",
            c.parent_comment_id AS "parentCommentId", c.body, c.created_at AS "createdAt"
     FROM comments c
     JOIN users u ON u.id = c.user_id
     JOIN recipes r ON r.id = c.recipe_id
     WHERE u.username = $1
     ORDER BY c.created_at DESC, c.id DESC`,
    [username],
  );
  return rows;
}

// { average, count } over all ratings on the user's recipes.
async function getUserRatingsReceived(username) {
  const { rows } = await pool.query(
    `SELECT COALESCE(AVG(rat.stars), 0)::float8 AS average, COUNT(rat.stars)::int AS count
     FROM ratings rat
     JOIN recipes r ON r.id = rat.recipe_id
     JOIN users u ON u.id = r.user_id
     WHERE u.username = $1`,
    [username],
  );
  return rows[0];
}

// Saved recipes grouped as [{ name, recipes }], collections A-Z.
async function getUserCollections(username) {
  const { rows } = await pool.query(
    `SELECT s.collection_name AS "collectionName", ${RECIPE_COLUMNS}
     ${RECIPE_FROM}
     JOIN saved_recipes s ON s.recipe_id = r.id
     JOIN users saver ON saver.id = s.user_id
     WHERE saver.username = $1
     ORDER BY s.collection_name, s.created_at DESC`,
    [username],
  );

  const collections = new Map();
  rows.forEach(({ collectionName, ...recipe }) => {
    if (!collections.has(collectionName)) collections.set(collectionName, { name: collectionName, recipes: [] });
    collections.get(collectionName).recipes.push(recipe);
  });
  return [...collections.values()];
}

// ---- Recipe submission (used by routes/recipes.js) ----

// Values come from validateRecipe(). Returns { id }.
async function createRecipe({
  userId, title, ingredients, instructions, cuisine, mealType,
  dietaryTags, cookTimeMinutes, difficulty, photoUrl,
}) {
  const { rows } = await pool.query(
    `INSERT INTO recipes (user_id, title, ingredients, instructions, cuisine, meal_type,
                          dietary_tags, cook_time_minutes, difficulty, photo_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id`,
    [userId, title, ingredients, instructions, cuisine, mealType,
      dietaryTags, cookTimeMinutes, difficulty, photoUrl],
  );
  return rows[0];
}

// ---- Saved recipes and collections ----

// Saving twice to the same collection is a no-op.
async function saveRecipe({ userId, recipeId, collectionName }) {
  await pool.query(
    `INSERT INTO saved_recipes (user_id, recipe_id, collection_name)
     VALUES ($1, $2, $3)
     ON CONFLICT DO NOTHING`,
    [userId, recipeId, collectionName],
  );
}

async function unsaveRecipe({ userId, recipeId, collectionName }) {
  await pool.query(
    `DELETE FROM saved_recipes
     WHERE user_id = $1 AND recipe_id = $2 AND collection_name = $3`,
    [userId, recipeId, collectionName],
  );
}

// Collections this user saved this recipe to, A-Z.
async function getRecipeSavedCollections(recipeId, userId) {
  const { rows } = await pool.query(
    `SELECT collection_name AS name
     FROM saved_recipes
     WHERE recipe_id = $1 AND user_id = $2
     ORDER BY collection_name`,
    [recipeId, userId],
  );
  return rows.map((row) => row.name);
}

// All of the user's collection names, A-Z.
async function getUserCollectionNames(userId) {
  const { rows } = await pool.query(
    `SELECT DISTINCT collection_name AS name
     FROM saved_recipes
     WHERE user_id = $1
     ORDER BY collection_name`,
    [userId],
  );
  return rows.map((row) => row.name);
}

module.exports = {
  searchRecipes,
  getSuggestions,
  getFeaturedRecipes,
  getRecipeById,
  getRecipeComments,
  createRecipeComment,
  submitRating,
  getUserRecipeRating,
  createUser,
  getUserForLogin,
  getUserByUsername,
  getUserRecipes,
  getUserComments,
  getUserRatingsReceived,
  getUserCollections,
  createRecipe,
  saveRecipe,
  unsaveRecipe,
  getRecipeSavedCollections,
  getUserCollectionNames,
};
