const REPORT_REASONS = [
    "Spam",
    "Harassment or bullying",
    "Hate speech",
    "Nudity or sexual content",
    "Violence or dangerous acts",
    "Misinformation",
    "Other"
];

(() => {
    const dialog = document.getElementById('post-dialog');
    const form = dialog.querySelector('form');
    const reason = form.elements.reason;
    const confirm = form.querySelector('.proceed');
    const cancel = form.querySelector('.dismiss');
    const error = form.querySelector('[role="alert"]');
    let selected;
    for (const label of REPORT_REASONS) reason.add(new Option(label, label));

    function closeMenus(except) {
        document.querySelectorAll('.post-options[open]').forEach(menu => {
            if (menu !== except) menu.open = false;
        });
    }
    document.addEventListener('focusin', event => closeMenus(event.target.closest('.post-options')));
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        const menu = document.querySelector('.post-options[open]');
        if (menu) {
            menu.open = false;
            menu.querySelector('summary').focus();
        }
    });
    document.addEventListener('click', event => {
        const menu = event.target.closest('.post-options');
        closeMenus(menu);
        const button = event.target.closest('button[data-action]');
        if (!menu || !button) return;
        menu.open = false;
        menu.querySelector('summary').focus();
        selected = menu.closest('article').dataset.postId;
        const action = button.dataset.action;
        if (action === 'copy') return copyPostLink(selected);
        const deleting = action === 'delete';
        dialog.dataset.action = action;
        dialog.querySelector('h2').textContent = deleting ? 'Delete this post?' : 'Report post';
        dialog.querySelector('.delete-explanation').hidden = !deleting;
        reason.disabled = deleting;
        reason.parentElement.hidden = deleting;
        reason.value = '';
        error.textContent = '';
        confirm.textContent = deleting ? 'Delete post' : 'Send report';
        dialog.showModal();
        (deleting ? cancel : reason).focus();
    });
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => {
        if (event.target === dialog && !confirm.disabled) dialog.close();
    });
    dialog.addEventListener('cancel', event => {
        if (confirm.disabled) event.preventDefault();
    });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (confirm.disabled) return;
        const deleting = dialog.dataset.action === 'delete';
        const fields = new URLSearchParams({post_id: selected});
        if (!deleting) fields.set('reason', reason.value);
        confirm.disabled = cancel.disabled = true;
        try {
            const path = deleting ? '/api/delete_post' : '/api/report_post';
            const response = await fetch(path, fetchOpts('POST', fields.toString()));
            const result = await response.json();
            if (!result.success) {
                error.textContent = result.message || 'Could not complete the request.';
                return;
            }
            dialog.close();
            if (deleting) {
                // Refresh counts and the empty state along with the post list.
                window.location.reload();
            } else {
                showNotification('Report sent.', 'success');
            }
        } catch {
            error.textContent = 'Could not confirm the request. Please check your connection.';
        } finally {
            confirm.disabled = cancel.disabled = false;
        }
    });
})();
