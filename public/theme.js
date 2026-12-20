(() => {
  const key = 'sweetspot.view';
  let view = 'modern';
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
  const zipToggle = document.getElementById('zip-toggle');
  zipToggle.addEventListener('click', () => {
    document.getElementById('zip-field').hidden = false;
    zipToggle.setAttribute('aria-expanded', 'true');
    zipToggle.hidden = true;
    document.getElementById('zip').focus();
  });
})();
