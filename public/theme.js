(() => {
  const key = 'sweetspot.view';
  let view = 'classic';
  try { view = localStorage.getItem(key) || view; } catch {}
  const button = document.getElementById('theme-toggle');
  function render() {
    document.documentElement.dataset.theme = view;
    button.textContent = view === 'modern' ? 'Classic view' : 'New look';
    button.setAttribute('aria-pressed', String(view === 'modern'));
    button.setAttribute('aria-label', view === 'modern' ? 'Switch to classic view' : 'Switch to new look');
  }
  button.addEventListener('click', () => {
    view = view === 'modern' ? 'classic' : 'modern';
    try { localStorage.setItem(key, view); } catch {}
    render();
  });
  render();
  const darkToggle = document.getElementById('dark-toggle');
  let dark = false;
  try { dark = localStorage.getItem('sweetspot.dark') === 'true'; } catch {}
  function renderDark() {
    document.documentElement.dataset.colorScheme = dark ? 'dark' : 'light';
    if (darkToggle) {
      darkToggle.textContent = dark ? 'Light mode' : 'Dark mode';
      darkToggle.setAttribute('aria-pressed', String(dark));
      darkToggle.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    }
  }
  if (darkToggle) darkToggle.addEventListener('click', () => {
    dark = !dark;
    try { localStorage.setItem('sweetspot.dark', String(dark)); } catch {}
    renderDark();
  });
  renderDark();
  const zipToggle = document.getElementById('zip-toggle');
  zipToggle.addEventListener('click', () => {
    document.getElementById('zip-field').hidden = false;
    zipToggle.setAttribute('aria-expanded', 'true');
    zipToggle.hidden = true;
    document.getElementById('zip').focus();
  });
})();
