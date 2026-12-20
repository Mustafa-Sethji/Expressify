(() => {
  const chats = document.getElementById('home-chats');
  async function loadContacts() {
    const response = await fetch('/api/dm/friends', fetchOpts('GET'));
    if (!response.ok) return;
    const { friends } = await response.json();
    if (!friends?.length) return;
    const list = chats.querySelector('ul');
    const icon = document.querySelector('.navbar [href="/dm"] .ui-icon');
    for (const friend of friends.slice(0, 4)) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = '/dm?friend=' + encodeURIComponent(friend.id);
      const src = resolveAvatar(friend.profilePicture);
      if (src === '/assets/avatar.svg') {
        const letter = document.createElement('span');
        letter.className = 'person-letter tone-' + (friend.id % 3);
        letter.setAttribute('aria-hidden', 'true');
        letter.textContent = Array.from(friend.username)[0]?.toUpperCase();
        link.append(letter);
      } else {
        const avatar = new Image();
        avatar.src = src;
        avatar.alt = '';
        link.append(avatar);
      }
      const name = document.createElement('strong');
      name.textContent = friend.username;
      link.append(name, icon.cloneNode(true));
      item.append(link);
      list.append(item);
    }
    chats.hidden = false;
  }
  const sidebar = window.matchMedia('(min-width: 811px)');
  function showContacts() {
    if (!sidebar.matches) return;
    sidebar.removeEventListener('change', showContacts);
    loadContacts().catch(() => { chats.hidden = true; });
  }
  sidebar.addEventListener('change', showContacts);
  showContacts();

  document.querySelectorAll('.invite-person').forEach(button => {
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const url = '/api/friend_request?action=send&user_id=' + encodeURIComponent(button.dataset.id);
        const response = await fetch(url, fetchOpts('POST'));
        const result = await response.json();
        if (!response.ok || result.status !== 'sent') throw new Error();
        button.textContent = 'Sent';
        button.setAttribute('aria-label', 'Friend request sent');
        showNotification('Friend request sent.', 'success');
      } catch {
        button.disabled = false;
        showNotification('Could not send a friend request. Try again.', 'error');
      }
    });
  });
})();
