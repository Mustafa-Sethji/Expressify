document.querySelectorAll('.password-toggle-btn').forEach(button => {
    const input = button.closest('.password-field-wrap').querySelector('input');
    const label = button.dataset.field || 'password';
    button.addEventListener('click', () => {
        const reveal = input.type === 'password';
        input.type = reveal ? 'text' : 'password';
        button.setAttribute('aria-pressed', String(reveal));
        button.setAttribute('aria-label', (reveal ? 'Hide ' : 'Show ') + label);
        const icon = button.querySelector('i');
        if (icon) icon.className = reveal ? 'fas fa-eye-slash' : 'fas fa-eye';
    });
});
