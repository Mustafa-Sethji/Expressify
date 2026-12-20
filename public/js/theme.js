(() => {
  const status = document.querySelector('[data-theme-status]');
  const form = status.closest('form');
  const options = form.elements.theme;
  const root = document.body.hasAttribute('data-theme') ? document.body : document.documentElement;
  let saved = root.dataset.theme;
  let saving = false;

  function apply(theme) {
    if (root === document.body) root.classList.replace(root.dataset.theme + '-theme', theme + '-theme');
    root.dataset.theme = theme;
  }

  form.addEventListener('change', async () => {
    apply(options.value);
    if (saving) return;
    saving = true;
    status.textContent = 'Saving…';
    // Serialize writes so a slow request cannot overwrite a later choice.
    while (options.value !== saved) {
      const theme = options.value;
      try {
        const response = await fetch(form.action, {
          method: 'POST',
          headers: { Accept: 'application/json' },
          body: new URLSearchParams(new FormData(form)),
          redirect: 'error',
          keepalive: true,
        });
        if (!response.ok || (await response.json()).theme !== theme) throw new Error();
        saved = theme;
      } catch {
        if (options.value !== theme) continue;
        options.value = saved;
        apply(saved);
        status.textContent = 'Could not save the theme. Please try again.';
        saving = false;
        return;
      }
    }
    status.textContent = 'Theme saved.';
    saving = false;
  });
})();
