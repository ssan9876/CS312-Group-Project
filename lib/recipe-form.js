// Server-side checks for the recipe submission form (views/recipe-form.ejs)
// and the photo upload settings. The browser checks are only a convenience:
// everything is checked again here, because anyone can send a POST by hand.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const options = require('../config/options');

const MAX_TITLE_LENGTH = 100;
const MAX_INGREDIENTS = 50;
const MAX_INGREDIENT_LENGTH = 200;
const MAX_INSTRUCTIONS_LENGTH = 10000;
const MAX_COOK_TIME_MINUTES = 24 * 60;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_PHOTO_MB = MAX_PHOTO_BYTES / (1024 * 1024);

// Only these image types are accepted. The extension comes from this list, never
// from the uploaded file name, so nobody can upload "photo.html".
const PHOTO_TYPES = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
};

// The first bytes of each image type, checked after upload so a renamed
// non-image file is rejected even if the browser claimed it was an image.
const PHOTO_SIGNATURES = {
  'image/jpeg': (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  'image/png': (bytes) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/gif': (bytes) => bytes.subarray(0, 4).toString('latin1') === 'GIF8',
  'image/webp': (bytes) => bytes.subarray(0, 4).toString('latin1') === 'RIFF'
    && bytes.subarray(8, 12).toString('latin1') === 'WEBP',
};

const UPLOAD_DIR = path.join(__dirname, '..', 'public', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Thrown for a photo of the wrong type, so the route can show it as a form error.
class PhotoTypeError extends Error {}

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    // A random name, so uploads never overwrite each other or reveal the original name.
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + PHOTO_TYPES[file.mimetype]),
  }),
  limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 30 },
  fileFilter: (req, file, cb) => {
    if (PHOTO_TYPES[file.mimetype]) return cb(null, true);
    cb(new PhotoTypeError('The photo must be a JPEG, PNG, GIF, or WebP image.'));
  },
});

// Runs multer for the "photo" field. Upload problems (too big, wrong type) become
// req.uploadError instead of a crash, so the form can show them with the other errors.
function photoUpload(req, res, next) {
  upload.single('photo')(req, res, (error) => {
    if (!error) return next();
    if (error instanceof PhotoTypeError) {
      req.uploadError = error.message;
    } else if (error instanceof multer.MulterError) {
      req.uploadError = error.code === 'LIMIT_FILE_SIZE'
        ? `The photo must be ${MAX_PHOTO_MB} MB or smaller.`
        : 'The photo could not be uploaded. Please try again.';
    } else {
      return next(error);
    }
    next();
  });
}

// True when the saved file really starts like the image type it claims to be.
async function photoLooksValid(file) {
  const handle = await fs.promises.open(file.path, 'r');
  try {
    const bytes = Buffer.alloc(12);
    await handle.read(bytes, 0, 12, 0);
    return PHOTO_SIGNATURES[file.mimetype]?.(bytes) ?? false;
  } finally {
    await handle.close();
  }
}

// Removes an uploaded photo that will not be used (the form had errors).
async function discardPhoto(file) {
  if (file) await fs.promises.unlink(file.path).catch(() => {});
}

// A form field as a string. A repeated field arrives as an array; keep the first.
function field(body, name) {
  const value = Array.isArray(body[name]) ? body[name][0] : body[name];
  return typeof value === 'string' ? value : '';
}

// Checkbox groups arrive as a string (one ticked) or an array (several).
function list(body, name) {
  const value = body[name];
  if (Array.isArray(value)) return value.filter((item) => typeof item === 'string');
  return typeof value === 'string' ? [value] : [];
}

// Returns { values, errors }. `values` refills the form and is what gets saved;
// `errors` is a list of messages for the form, and empty means valid.
function validateRecipe(body = {}) {
  const ingredientsText = field(body, 'ingredients');
  const cookTimeText = field(body, 'cookTimeMinutes').trim();
  const values = {
    title: field(body, 'title').trim(),
    ingredientsText,
    ingredients: ingredientsText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
    instructions: field(body, 'instructions').trim(),
    cuisine: field(body, 'cuisine'),
    mealType: field(body, 'mealType'),
    dietaryTags: [...new Set(list(body, 'dietaryTags'))],
    cookTimeText,
    cookTimeMinutes: Number(cookTimeText),
    difficulty: field(body, 'difficulty'),
  };
  const errors = [];

  if (!values.title) errors.push('Enter a title.');
  else if (values.title.length > MAX_TITLE_LENGTH) errors.push(`The title must be ${MAX_TITLE_LENGTH} characters or fewer.`);

  if (!values.ingredients.length) errors.push('Enter at least one ingredient.');
  else if (values.ingredients.length > MAX_INGREDIENTS) errors.push(`Enter at most ${MAX_INGREDIENTS} ingredients.`);
  else if (values.ingredients.some((line) => line.length > MAX_INGREDIENT_LENGTH)) {
    errors.push(`Each ingredient must be ${MAX_INGREDIENT_LENGTH} characters or fewer.`);
  }

  if (!values.instructions) errors.push('Enter the instructions.');
  else if (values.instructions.length > MAX_INSTRUCTIONS_LENGTH) {
    errors.push(`The instructions must be ${MAX_INSTRUCTIONS_LENGTH} characters or fewer.`);
  }

  if (!options.CUISINES.includes(values.cuisine)) errors.push('Choose a cuisine from the list.');
  if (!options.MEAL_TYPES.includes(values.mealType)) errors.push('Choose a meal type from the list.');
  if (values.dietaryTags.some((tag) => !options.DIETARY_TAGS.includes(tag))) {
    errors.push('Choose dietary tags from the list only.');
  }
  if (!/^\d+$/.test(cookTimeText) || values.cookTimeMinutes < 1 || values.cookTimeMinutes > MAX_COOK_TIME_MINUTES) {
    errors.push(`Cook time must be a whole number of minutes from 1 to ${MAX_COOK_TIME_MINUTES}.`);
  }
  if (!options.DIFFICULTIES.includes(values.difficulty)) errors.push('Choose a difficulty from the list.');

  return { values, errors };
}

const MAX_COLLECTION_NAME_LENGTH = 50;

// The collection a recipe is saved to. Blank means the default, "Favorites".
// Returns { name } or { error }.
function parseCollectionName(body = {}) {
  const name = field(body, 'collection').trim().replace(/\s+/g, ' ') || 'Favorites';
  if (name.length > MAX_COLLECTION_NAME_LENGTH) {
    return { error: `Collection names must be ${MAX_COLLECTION_NAME_LENGTH} characters or fewer.` };
  }
  return { name };
}

module.exports = {
  MAX_PHOTO_MB,
  MAX_TITLE_LENGTH,
  MAX_COOK_TIME_MINUTES,
  MAX_COLLECTION_NAME_LENGTH,
  photoUpload,
  photoLooksValid,
  discardPhoto,
  validateRecipe,
  parseCollectionName,
  field,
};
