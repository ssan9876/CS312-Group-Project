// Login helpers for routes.
//
// Put requireLogin in front of any route that needs an account, for example:
//   router.post('/:id/ratings', requireLogin, async (req, res) => { ... });
// Inside the handler, req.session.user is { id, username }.
// After logging in, people go back to the page they asked for. A form POST
// (Save, Rate) cannot be replayed, so it goes back to the page the form was on:
// its `returnTo` field, or else the recipe page the form belongs to.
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

// Only same-site paths like /recipes/3, so a crafted link cannot send people
// to another website after they log in.
function safeReturnTo(url) {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\') ? url : '/';
}

module.exports = { requireLogin, safeReturnTo };
