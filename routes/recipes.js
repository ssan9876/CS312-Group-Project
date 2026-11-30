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

// Shows the submission form, refilled with `values` and any `errors` after a failed submit.
function renderRecipeForm(res, { values = {}, errors = [] } = {}) {
  res.status(errors.length ? 400 : 200).render('recipe-form', {
    title: 'Submit a recipe',
    options,
    values,
    errors,
    maxPhotoMb: MAX_PHOTO_MB,
  });
}

// Recipe submission form. Both routes must stay above /:id.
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

//The ratings section
router.post('/:id/ratings', requireLogin, async (req, res, next) => {
  try {
    // Making sure the user is real by id
    if (!/^\d+$/.test(req.params.id)) return next();

    const recipeId = Number(req.params.id);

    // Making sure that the recipe is real
    const recipe = await queries.getRecipeById(recipeId);
    if (!recipe) return next();

    // Get the rating from the user
    const stars = Number(req.body.stars);

    // Allowing for only a 5 star review, no less and no more
    if (!/^[1-5]$/.test(String(req.body.stars))) {
      return res.redirect(`/recipes/${recipeId}`);
    }

    // checks if user recipe and if true, can't rate own recipe
    if (Number(recipe.userID) === Number(req.session.user.id)) {
      return res.redirect(`/recipes/${recipeId}`);
    }

    // Save the rating to sql
    await queries.submitRating({
      recipeId,
      userId: req.session.user.id,
      stars,
    });

    // Go back to the recipe page
    res.redirect(`/recipes/${recipeId}#recipe-rating`);
  } catch (error) {
    next(error);
  }
});


//The comments section and replies
router.post('/:id/comments', requireLogin, async (req, res, next) => {
  try {
    // Making sure that the recipe is valid
    if (!/^\d+$/.test(req.params.id)) return next();

    const recipeId = Number(req.params.id);

    // Making sure the recipe exists on the database
    const recipe = await queries.getRecipeById(recipeId);
    if (!recipe) return next();

    // Get the comment and remove the whitespace if any
    const body = typeof req.body.body === 'string'
      ? req.body.body.trim()
      : '';

    // Limits the comment to make sure it's not empty and doesn't exceed maximum 1000
    if (!body || body.length > 1000) {
      return res.redirect(`/recipes/${recipeId}`);
    }

    //Differentating the comments and replys with empty parentcommendid and oen with a number for reply
    let parentCommentId = null;

    if (req.body.parentCommentId) {
      if (!/^\d+$/.test(req.body.parentCommentId)) {
        return res.redirect(`/recipes/${recipeId}`);
      }

      parentCommentId = Number(req.body.parentCommentId);
    }

    // Have the comment saved on the user logged in
    const comment = await queries.createRecipeComment({
      recipeId,
      userId: req.session.user.id,
      parentCommentId,
      body,
    });

    // check if the comment exists for the reply to exists to
    if (!comment) {
      return res.redirect(`/recipes/${recipeId}`);
    }

    // This returns to the recipe and show comment
    res.redirect(`/recipes/${recipeId}#comment-${comment.id}`);
  } catch (error) {
    next(error);
  }
});

// Saved recipes. A recipe can be in several of the user's collections
// ("Favorites", "Breakfast ideas", ...). The forms send `collection` (blank
// means Favorites) and `returnTo`, the page to go back to afterwards.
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
