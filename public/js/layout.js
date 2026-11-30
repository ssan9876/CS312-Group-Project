// Phone and tablet layout helpers. Everything still works without this file:
// the menu links stay visible and the filters stay open.
(() => {
  const SMALL_SCREEN = window.matchMedia('(max-width: 600px)');
  const MEDIUM_SCREEN = window.matchMedia('(max-width: 900px)');

  // Menu button: on phones the nav links fold away behind it.
  const toggle = document.querySelector('.nav-toggle');
  const nav = document.getElementById('site-nav');
  if (toggle && nav) {
    document.documentElement.classList.add('has-nav-toggle');
    toggle.hidden = false;

    const setOpen = (open) => {
      toggle.setAttribute('aria-expanded', String(open));
      nav.classList.toggle('open', open);
    };
    toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && nav.classList.contains('open')) {
        setOpen(false);
        toggle.focus();
      }
    });
    // Going back to a wide screen closes the phone menu.
    SMALL_SCREEN.addEventListener('change', (event) => { if (!event.matches) setOpen(false); });
  }

  // Filters: start folded on phones and tablets so the results show first,
  // unless a filter is already applied.
  const filters = document.querySelector('details.filters');
  if (filters && filters.dataset.collapseOnSmall === 'true' && MEDIUM_SCREEN.matches) {
    filters.open = false;
  }
  // On a wide screen the filters are a sidebar and always open.
  if (filters) {
    filters.querySelector('summary').addEventListener('click', (event) => {
      if (!MEDIUM_SCREEN.matches) event.preventDefault();
    });
    MEDIUM_SCREEN.addEventListener('change', (event) => {
      if (!event.matches) filters.open = true;
    });
  }
})();
