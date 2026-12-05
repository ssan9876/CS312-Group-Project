// Phone and tablet helpers. Without this file the menu and filters just stay open.
(() => {
  const SMALL_SCREEN = window.matchMedia('(max-width: 600px)');
  const MEDIUM_SCREEN = window.matchMedia('(max-width: 900px)');

  // Phone menu button.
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
    SMALL_SCREEN.addEventListener('change', (event) => { if (!event.matches) setOpen(false); });
  }

  // Filters start folded on small screens unless one is applied.
  const filters = document.querySelector('details.filters');
  if (filters && filters.dataset.collapseOnSmall === 'true' && MEDIUM_SCREEN.matches) {
    filters.open = false;
  }
  // On wide screens the filters are a sidebar that stays open.
  if (filters) {
    filters.querySelector('summary').addEventListener('click', (event) => {
      if (!MEDIUM_SCREEN.matches) event.preventDefault();
    });
    MEDIUM_SCREEN.addEventListener('change', (event) => {
      if (!event.matches) filters.open = true;
    });
  }
})();
