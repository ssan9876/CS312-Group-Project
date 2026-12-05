// Middleware for routes that need an account; sets up the redirect back after
// login. A POST cannot be replayed, so it returns to the form's `returnTo` page,
// or else the recipe page the form belongs to.
function requireLogin(req, res, next) {
  if (req.session.user) return next();
  if (req.method === 'GET') {
    req.session.returnTo = req.originalUrl;
  } else {
    const formPage = typeof req.body?.returnTo === 'string' ? req.body.returnTo : '';
    const recipePage = req.baseUrl === '/recipes' && /^\/\d+\//.test(req.path) ? `/recipes${req.path.split('/').slice(0, 2).join('/')}` : '';
    req.session.returnTo = safeReturnTo(formPage || recipePage || '/');
  }
  res.redirect('/login');
}

// Allows only same-site paths, so a crafted link cannot redirect off-site.
function safeReturnTo(url) {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\') ? url : '/';
}

module.exports = { requireLogin, safeReturnTo };
