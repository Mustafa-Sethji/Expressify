(() => {
  const viewer = document.getElementById('media-viewer');
  const stage = viewer.querySelector('.viewer-stage');
  const prev = viewer.querySelector('.viewer-prev');
  const next = viewer.querySelector('.viewer-next');
  const gallery = document.getElementById('gallery');
  const latest = document.getElementById('latest');
  const switcher = document.querySelector('.view-switch');
  const items = Array.from(document.querySelectorAll('.home-post-card .post-image'), media => {
    const post = media.closest('article');
    return {
      post, media,
      author: post.querySelector('.post-user-info strong').textContent,
      video: media.tagName === 'VIDEO',
    };
  });
  let index = 0;

  function openItem(position) {
    index = (position + items.length) % items.length;
    const {media, author, video} = items[index];
    const full = media.cloneNode(false);
    full.removeAttribute('class');
    if (video) {
      media.pause();
      full.playsInline = true;
    } else {
      full.loading = 'eager';
      full.alt = 'Photo by ' + author;
    }
    stage.replaceChildren(full);
    viewer.querySelector('.viewer-info span').textContent = (index + 1) + ' / ' + items.length + ' · ' + author;
    if (!viewer.open) viewer.showModal();
  }
  prev.hidden = next.hidden = items.length < 2;
  prev.onclick = () => openItem(index - 1);
  next.onclick = () => openItem(index + 1);
  viewer.querySelector('.viewer-close').onclick = () => viewer.close();
  viewer.addEventListener('close', () => stage.replaceChildren());
  viewer.addEventListener('click', event => {
    if (event.target === viewer || event.target === stage) viewer.close();
  });
  viewer.addEventListener('keydown', event => {
    if (event.target.tagName === 'VIDEO' || items.length < 2) return;
    if (event.key === 'ArrowLeft') openItem(index - 1);
    if (event.key === 'ArrowRight') openItem(index + 1);
  });
  // Leave pinch zoom and native video scrubbing alone.
  let start;
  stage.addEventListener('touchstart', event => {
    start = event.touches.length === 1 && event.target.tagName !== 'VIDEO' ? event.touches[0] : null;
  }, { passive: true });
  stage.addEventListener('touchend', event => {
    if (!start || items.length < 2 || window.visualViewport?.scale > 1) return;
    const end = event.changedTouches[0];
    const dx = end.clientX - start.clientX;
    const dy = end.clientY - start.clientY;
    start = null;
    if (Math.abs(dx) > Math.max(50, Math.abs(dy) * 2)) openItem(index - Math.sign(dx));
  }, { passive: true });
  viewer.querySelector('.viewer-info button').onclick = () => {
    viewer.close();
    if (gallery) showGallery(false);
    const post = items[index].post;
    post.querySelector('.post-user').focus({ preventScroll: true });
    post.scrollIntoView({ block: 'start' });
  };

  // Keep native video controls in the timeline. Photos open at their original aspect ratio.
  items.forEach(({media, author, video}, position) => {
    if (video) return;
    const button = document.createElement('button');
    button.className = 'view-photo';
    button.type = 'button';
    button.setAttribute('aria-label', 'Enlarge photo by ' + author);
    button.onclick = () => openItem(position);
    media.replaceWith(button);
    button.append(media);
  });

  function buildTiles() {
    gallery.querySelector('.stream-empty').hidden = !!items.length;
    items.forEach(({media, author, video}, position) => {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'gallery-tile';
      tile.setAttribute('aria-label', (video ? 'Video' : 'Photo') + ' by ' + author);
      const thumb = media.cloneNode(false);
      thumb.removeAttribute('class');
      const label = document.createElement('span');
      if (video) {
        thumb.controls = false;
        thumb.muted = true;
        thumb.playsInline = true;
        const play = document.createElement('i');
        play.className = 'fas fa-play';
        label.append(play);
      } else {
        thumb.alt = '';
      }
      label.append(author);
      tile.append(thumb, label);
      tile.onclick = () => openItem(position);
      gallery.append(tile);
    });
  }

  function showGallery(open) {
    if (open) {
      latest.querySelectorAll('video').forEach(video => video.pause());
      if (!gallery.querySelector('.gallery-tile')) buildTiles();
    }
    latest.hidden = open;
    gallery.hidden = !open;
    for (const button of switcher.children) {
      button.setAttribute('aria-pressed', String(button.getAttribute('aria-controls') === (open ? 'gallery' : 'latest')));
    }
  }
  if (gallery) {
    switcher.hidden = false;
    for (const button of switcher.children) {
      button.onclick = () => showGallery(button.getAttribute('aria-controls') === 'gallery');
    }
  }
})();
