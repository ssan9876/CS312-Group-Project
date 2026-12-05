const router = require('express').Router();
const queries = require('../db/queries');
const options = require('../config/options');
const { requireLogin, safeReturnTo } = require('../lib/auth');
const {
  MAX_PHOTO_MB,
  photoUpload,
  photoLooksValid,
  discardPhoto,
  validateRecipe,
  parseCollectionName,
  field,
} = require('../lib/recipe-form');

// Renders the submission form, refilled after a failed submit.
function renderRecipeForm(res, { values = {}, errors = [] } = {}) {
  res.status(errors.length ? 400 : 200).render('recipe-form', {
    title: 'Submit a recipe',
    options,
    values,
    errors,
    maxPhotoMb: MAX_PHOTO_MB,
  });
}

// Must stay above /:id.
router.get('/new', requireLogin, (req, res) => {
  renderRecipeForm(res);
});

router.post('/', requireLogin, photoUpload, async (req, res, next) => {
  const photo = req.file;
  try {
    const { values, errors } = validateRecipe(req.body);
    if (req.uploadError) errors.push(req.uploadError);
    else if (photo && !(await photoLooksValid(photo))) {
      errors.push('The photo must be a real JPEG, PNG, GIF, or WebP image.');
    }

    if (errors.length) {
      await discardPhoto(photo);
      return renderRecipeForm(res, { values, errors });
    }

    const recipe = await queries.createRecipe({
      userId: req.session.user.id,
      title: values.title,
      ingredients: values.ingredients,
      instructions: values.instructions,
      cuisine: values.cuisine,
      mealType: values.mealType,
      dietaryTags: values.dietaryTags,
      cookTimeMinutes: values.cookTimeMinutes,
      difficulty: values.difficulty,
      photoUrl: photo ? `/uploads/${photo.filename}` : null,
    });
    res.redirect(`/recipes/${recipe.id}`);
  } catch (error) {
    await discardPhoto(photo);
    next(error);
  }
});

router.get('/:id', async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return next();

  const id = Number(req.params.id);
  const recipe = await queries.getRecipeById(id);
  if (!recipe) return next();

  const user = req.session.user;
  const [comments, userRating, savedCollections, collectionNames] = await Promise.all([
    queries.getRecipeComments(id),
    user ? queries.getUserRecipeRating(id, user.id) : null,
    user ? queries.getRecipeSavedCollections(id, user.id) : [],
    user ? queries.getUserCollectionNames(user.id) : [],
  ]);
  res.render('recipe', {
    title: recipe.title,
    recipe,
    comments,
    userRating,
    savedCollections,
    collectionNames,
  });
});

// Adds or updates the user's 1-5 star rating. Owners cannot rate their own recipe.
router.post('/:id/ratings', requireLogin, async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return next();
  const recipeId = Number(req.params.id);
  const recipe = await queries.getRecipeById(recipeId);
  if (!recipe) return next();

  const starsText = field(req.body, 'stars');
  if (/^[1-5]$/.test(starsText) && recipe.userID !== req.session.user.id) {
    await queries.submitRating({ recipeId, userId: req.session.user.id, stars: Number(starsText) });
  }
  res.redirect(`/recipes/${recipeId}#recipe-rating`);
});

const MAX_COMMENT_LENGTH = 1000;

// A comment, or a reply when parentCommentId is set.
router.post('/:id/comments', requireLogin, async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return next();
  const recipeId = Number(req.params.id);
  const recipe = await queries.getRecipeById(recipeId);
  if (!recipe) return next();

  const back = `/recipes/${recipeId}#comments`;
  const body = field(req.body, 'body').trim();
  const parentText = field(req.body, 'parentCommentId');
  if (!body || body.length > MAX_COMMENT_LENGTH || (parentText && !/^\d+$/.test(parentText))) {
    return res.redirect(back);
  }

  const comment = await queries.createRecipeComment({
    recipeId,
    userId: req.session.user.id,
    parentCommentId: parentText ? Number(parentText) : null,
    body,
  });
  res.redirect(comment ? `/recipes/${recipeId}#comment-${comment.id}` : back);
});

// Save to or remove from a collection. Forms send `collection` (blank means
// Favorites) and `returnTo`.
async function changeSaved(req, res, next, change) {
  try {
    if (!/^\d+$/.test(req.params.id)) return next();
    const recipeId = Number(req.params.id);
    const back = safeReturnTo(field(req.body, 'returnTo') || `/recipes/${recipeId}`);

    const recipe = await queries.getRecipeById(recipeId);
    if (!recipe) return next();

    const { name, error } = parseCollectionName(req.body);
    if (error) {
      req.session.flash = error;
      return res.redirect(back);
    }

    await change({ userId: req.session.user.id, recipeId, collectionName: name });
    req.session.flash = change === queries.saveRecipe
      ? `Saved "${recipe.title}" to ${name}.`
      : `Removed "${recipe.title}" from ${name}.`;
    res.redirect(back);
  } catch (error) {
    next(error);
  }
}

router.post('/:id/save', requireLogin, (req, res, next) => changeSaved(req, res, next, queries.saveRecipe));
router.post('/:id/unsave', requireLogin, (req, res, next) => changeSaved(req, res, next, queries.unsaveRecipe));

module.exports = router;
