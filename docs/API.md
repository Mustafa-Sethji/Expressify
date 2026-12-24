# Expressify API examples

Use the [route table](../README.md#first-party-routes-and-apis) for the full list. These examples run in the browser console on **your own local Expressify instance**. Sign in and open `/home` first. The browser supplies the session cookie. Copy each block in order.

## Publish a text post

This creates a post visible to other members of the instance. POST requests require the current page's CSRF token in the `X-XSRF-TOKEN` header or the `_csrf` form field.

```js
const csrf = document.querySelector('meta[name="csrf-token"]').content;
async function submit(path, fields) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { Accept: 'application/json', 'X-XSRF-TOKEN': csrf },
    body: new URLSearchParams(fields),
    redirect: 'error'
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}
await submit('/posts', { content: 'Skate session at sunset', place: 'Marine Drive' });
```

The server returns HTTP 201 with `{"success":true}`. For an attachment, use multipart `FormData` with the file in the `media` field. Let the browser set the multipart boundary.

## Like the post and comment

The create response omits the post ID. Load the updated feed and select the first post. Check the caption before interacting with it.

```js
const html = await (await fetch('/home')).text();
const feed = new DOMParser().parseFromString(html, 'text/html');
const post = feed.querySelector('article[data-post-id]');
const postId = post.dataset.postId;
console.log(postId, post.innerText || post.textContent);
```

```js
await submit('/api/likes?post_id=' + postId, {});
await submit('/api/comments', {
  action: 'add', post_id: postId, comment: 'Meet at the promenade at 6!'
});
await (await fetch('/api/get_comments?post_id=' + postId)).json();
```

A first like on an empty post returns `{"success":true,"liked":true,"count":1}`. Sending the same request again removes it. The comments endpoint returns `success` and a `comments` array, newest first. Each entry includes the author, text, creation time and a `canDelete` flag.

## Chat with MAAS

The server checks the origin and signed-in session when opening `/ws`. The example finds MAAS by name and sends a local greeting. It closes the extra socket when the reply arrives.

```js
const { friends } = await (await fetch('/api/dm/friends')).json();
const bot = friends.find(friend => friend.username === 'MAAS AI');
const socket = new WebSocket('/ws');
socket.onopen = () => socket.send(JSON.stringify({
  type: 'message', receiverId: bot.id, content: 'Hello'
}));
socket.onmessage = ({ data }) => {
  const { type, payload } = JSON.parse(data);
  console.log(type, payload);
  if (type === 'error' || payload.senderId === bot.id) socket.close();
};
```

Expect two `message` events. The first echoes your saved greeting, and the second contains the assistant's reply. Each message payload includes `id`, `senderId`, `receiverId`, `senderName`, `content` and `createdAt`. For a conversation between members, use the ID of an accepted friend. Signing out clears MAAS history.
