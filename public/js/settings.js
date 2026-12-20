(() => {
    const tabs = Array.from(document.querySelectorAll('.preference-tabs button'));
    function selectTab(tab) {
        for (const button of tabs) {
            const selected = button === tab;
            button.setAttribute('aria-selected', String(selected));
            button.tabIndex = selected ? 0 : -1;
            document.getElementById(button.getAttribute('aria-controls')).hidden = !selected;
        }
    }
    function openTab(tab) {
        selectTab(tab);
        history.replaceState(null, '', '#' + tab.dataset.panel);
        document.querySelector('.save-feedback')?.remove();
        tab.focus();
    }
    tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => openTab(tab));
        tab.addEventListener('keydown', event => {
            const next = ['ArrowDown', 'ArrowRight'].includes(event.key);
            const previous = ['ArrowUp', 'ArrowLeft'].includes(event.key);
            if (!next && !previous) return;
            event.preventDefault();
            openTab(tabs[(index + (next ? 1 : -1) + tabs.length) % tabs.length]);
        });
    });
    selectTab(tabs.find(button => button.dataset.panel === location.hash.slice(1)) || tabs[0]);
    const editor = document.querySelector('.avatar-editor');
    const input = editor.elements.profile_picture;
    const img = document.getElementById('portrait');
    const originalPhoto = img.src;
    const actions = editor.querySelector('.portrait-actions');
    const error = editor.querySelector('.portrait-error');
    let preview;
    function resetPhoto() {
        if (preview) URL.revokeObjectURL(preview);
        img.src = originalPhoto;
        img.alt = 'Current profile photo';
        actions.hidden = true;
        error.textContent = '';
    }
    editor.addEventListener('reset', resetPhoto);
    input.addEventListener('change', () => {
        resetPhoto();
        const file = input.files[0];
        if (!file) return;
        if (file.size > 10 * 1024 * 1024 || !/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
            input.value = '';
            error.textContent = 'Choose a JPEG, PNG, GIF or WebP up to 10 MB.';
            return;
        }
        preview = URL.createObjectURL(file);
        img.src = preview;
        img.alt = 'Selected profile photo';
        actions.hidden = false;
    });
})();
