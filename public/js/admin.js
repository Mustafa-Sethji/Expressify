(() => {
  const dialog = document.getElementById('confirm');
  const confirm = dialog.querySelector('[value="confirm"]');
  let pending;

  document.addEventListener('click', event => {
    const button = event.target.closest('[data-warning]');
    if (!button) return;
    pending = button.form;
    const label = button.textContent;
    dialog.querySelector('h2').textContent = label + '?';
    dialog.querySelector('p').textContent = button.dataset.warning;
    confirm.textContent = label;
    dialog.returnValue = 'cancel';
    dialog.showModal();
  });
  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'confirm') pending.requestSubmit();
    pending = null;
  });
})();
