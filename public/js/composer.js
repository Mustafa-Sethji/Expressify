(() => {
  const form = document.getElementById('composer');
  const caption = form.elements.content;
  const media = form.elements.media;
  const stage = document.getElementById('media-stage');
  const picker = stage.querySelector('.media-picker');
  const preview = stage.querySelector('.composer-preview');
  const photo = preview.querySelector('img');
  const video = preview.querySelector('video');
  const fallback = preview.querySelector('.preview-fallback');
  const error = form.querySelector('.composer-error');
  const submit = form.querySelector('.share-post');
  const draftKey = form.dataset.member && 'expressify_quick_post_draft:' + form.dataset.member;
  let objectURL;

  if (draftKey) {
    const toggle = document.getElementById('place-toggle');
    const locationRow = document.getElementById('quick-location');
    function setLocationOpen(open) {
      locationRow.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      if (!open) form.elements.place.value = '';
      (open ? form.elements.place : toggle).focus();
    }
    toggle.addEventListener('click', () => setLocationOpen(locationRow.hidden));
    locationRow.querySelector('button').addEventListener('click', () => setLocationOpen(false));

    try {
      caption.value ||= localStorage.getItem(draftKey) || '';
    } catch { /* Storage can be disabled. */ }
    caption.addEventListener('input', () => {
      try {
        if (caption.value) localStorage.setItem(draftKey, caption.value);
        else localStorage.removeItem(draftKey);
      } catch { /* The editor still works without draft storage. */ }
    });
    caption.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    function fitCaption() {
      caption.style.height = 'auto';
      caption.style.height = caption.scrollHeight + 'px';
    }
    caption.addEventListener('input', fitCaption);
    new ResizeObserver(() => { if (caption.clientWidth) fitCaption(); }).observe(caption.parentNode);
    fitCaption();
  }

  function countCaption() {
    document.getElementById('caption-count').textContent =
      caption.value.length.toLocaleString('en-US') + ' / ' + caption.maxLength.toLocaleString('en-US');
  }

  function showMedia() {
    error.textContent = '';
    video.pause();
    for (const item of [photo, video]) {
      item.hidden = true;
      item.removeAttribute('src');
    }
    if (objectURL) URL.revokeObjectURL(objectURL);
    fallback.hidden = true;

    let file = media.files[0];
    if (file && file.size > 10 * 1024 * 1024) {
      error.textContent = 'Choose a file up to 10 MB.';
    } else if (file && !/\.(jpe?g|png|gif|webp|mp4|mov)$/i.test(file.name) &&
        !/^(image\/(jpeg|png|gif|webp)|video\/(mp4|quicktime))$/.test(file.type)) {
      error.textContent = 'Choose a JPEG, PNG, GIF, WebP, MP4 or MOV file.';
    }
    if (error.textContent) {
      media.value = '';
      file = null;
    }

    picker.hidden = !!file;
    preview.hidden = !file;
    media.tabIndex = file ? -1 : 0;
    if (!file) return;

    const item = file.type.startsWith('video/') || /\.(mp4|mov)$/i.test(file.name) ? video : photo;
    objectURL = URL.createObjectURL(file);
    item.onerror = () => {
      if (item.src !== objectURL) return;
      item.hidden = true;
      fallback.textContent = file.name + ' — Preview unavailable';
      fallback.hidden = false;
    };
    item.src = objectURL;
    item.hidden = false;
  }

  media.addEventListener('change', showMedia);
  document.getElementById('change-media').addEventListener('click', () => media.click());
  document.getElementById('remove-media').addEventListener('click', () => {
    media.value = '';
    showMedia();
    media.focus();
  });
  stage.addEventListener('dragover', event => {
    event.preventDefault();
    stage.classList.add('drag-over');
  });
  stage.addEventListener('dragleave', event => {
    if (!stage.contains(event.relatedTarget)) stage.classList.remove('drag-over');
  });
  stage.addEventListener('drop', event => {
    event.preventDefault();
    stage.classList.remove('drag-over');
    const files = event.dataTransfer.files;
    if (files.length !== 1) {
      error.textContent = 'Drop one photo or video at a time.';
      return;
    }
    media.files = files;
    showMedia();
  });
  caption.addEventListener('input', countCaption);
  form.addEventListener('input', () => { error.textContent = ''; });

  // Keep the selected file and draft in the browser if the server rejects a post.
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    if (!media.files.length && !caption.value.trim()) {
      error.textContent = 'Add a photo, video or caption to post.';
      caption.focus();
      return;
    }
    submit.disabled = true;
    submit.querySelector('span').textContent = 'Posting…';
    error.textContent = '';
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new FormData(form),
      });
      if (response.redirected || response.status === 403) {
        error.textContent = 'Your session has expired. Sign in again to post.';
        return;
      }
      const result = await response.json();
      if (!response.ok || !result.success) {
        error.textContent = result.message || 'Could not publish your post.';
        return;
      }
      form.reset();
      if (draftKey) {
        try { localStorage.removeItem(draftKey); } catch { /* Storage can be disabled. */ }
      }
      showMedia();
      countCaption();
      window.location.assign('/home');
    } catch {
      error.textContent = 'Could not confirm your post. Check your connection and your feed.';
    } finally {
      submit.disabled = false;
      submit.querySelector('span').textContent = 'Post';
    }
  });
  countCaption();
  if (media.files.length) showMedia();
})();
