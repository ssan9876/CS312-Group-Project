const router = require('express').Router();
const bcrypt = require('bcryptjs');
const queries = require('../db/queries');
const { safeReturnTo } = require('../lib/auth');
const { field } = require('../lib/recipe-form');

const HASH_ROUNDS = 12;
const MAX_PASSWORD_BYTES = 72; // bcrypt ignores anything past 72 bytes
const MIN_PASSWORD_LENGTH = 8;
const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,30}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_NAME_LENGTH = 50;

// Compared against for unknown usernames so timing does not reveal which accounts exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', HASH_ROUNDS);

// Returns { values, password, errors }. `values` refills the form and is what gets saved.
function validateSignup(body = {}) {
  const values = {
    email: field(body, 'email').trim().toLowerCase(),
    username: field(body, 'username').trim(),
    firstName: field(body, 'firstName').trim(),
    lastName: field(body, 'lastName').trim(),
  };
  const password = field(body, 'password');
  const errors = [];

  if (!EMAIL_PATTERN.test(values.email) || values.email.length > 254) {
    errors.push('Enter a valid email address.');
  }
  if (!USERNAME_PATTERN.test(values.username)) {
    errors.push('Username must be 3-30 characters: letters, numbers, and underscores only.');
  }
  if (!values.firstName || values.firstName.length > MAX_NAME_LENGTH) {
    errors.push(`First name is required (up to ${MAX_NAME_LENGTH} characters).`);
  }
  if (!values.lastName || values.lastName.length > MAX_NAME_LENGTH) {
    errors.push(`Last name is required (up to ${MAX_NAME_LENGTH} characters).`);
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    errors.push(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  } else if (Buffer.byteLength(password) > MAX_PASSWORD_BYTES) {
    errors.push(`Password must be at most ${MAX_PASSWORD_BYTES} characters.`);
  }
  if (password !== field(body, 'confirmPassword')) {
    errors.push('Passwords do not match.');
  }
  return { values, password, errors };
}

// Regenerates the session (prevents session fixation) and returns the redirect path.
function logIn(req, user) {
  const returnTo = req.session.returnTo;
  return new Promise((resolve, reject) => {
    req.session.regenerate((regenerateError) => {
      if (regenerateError) return reject(regenerateError);
      req.session.user = { id: user.id, username: user.username };
      req.session.save((saveError) => (saveError ? reject(saveError) : resolve(safeReturnTo(returnTo))));
    });
  });
}

// ?returnTo= lets "Log in to ..." links come back to the same page.
router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/');
  if (typeof req.query.returnTo === 'string') req.session.returnTo = safeReturnTo(req.query.returnTo);
  res.render('login', { title: 'Log in' });
});

router.get('/signup', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('signup', { title: 'Sign up' });
});

router.post('/signup', async (req, res) => {
  const { values, password, errors } = validateSignup(req.body);
  const showForm = (messages) => res.status(400).render('signup', { title: 'Sign up', errors: messages, values });
  if (errors.length) return showForm(errors);

  let user;
  try {
    const passwordHash = await bcrypt.hash(password, HASH_ROUNDS);
    user = await queries.createUser({ ...values, passwordHash });
  } catch (error) {
    if (error.code === '23505') { // unique violation
      const taken = error.constraint === 'users_email_key' ? 'An account with that email already exists.' : 'That username is taken.';
      return showForm([taken]);
    }
    throw error;
  }

  res.redirect(await logIn(req, user));
});

router.post('/login', async (req, res) => {
  const username = field(req.body, 'username').trim();
  const password = field(req.body, 'password');

  const user = username && password ? await queries.getUserForLogin(username) : null;
  const passwordMatches = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);

  if (!user || !passwordMatches) {
    return res.status(401).render('login', {
      title: 'Log in',
      errors: ['Incorrect username or password.'],
      values: { username },
    });
  }

  res.redirect(await logIn(req, user));
});

router.post('/logout', (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('recipes.sid');
    res.redirect('/');
  });
});

module.exports = router;
