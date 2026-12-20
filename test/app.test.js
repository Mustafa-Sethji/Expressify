const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { MongoClient, Long } = require('mongodb');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const WebSocket = require('ws');
const { createApp } = require('../server/app');

const pass = 'Sample-2026';
let replSet, client, app, url, uploads, db;
before(async () => {
  // Never use .env or an external database for the tests.
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, name: 'testRS' },
  });
  client = new MongoClient(replSet.getUri(), {
    serverSelectionTimeoutMS: 15000,
  });
  await client.connect();
  uploads = await fs.mkdtemp(path.join(os.tmpdir(), 'expressify-test-'));
  db = client.db('expressify_test');
  await db.collection('counters').insertOne({ _id: 'users', value: Long.fromNumber(99) });
  app = await createApp({
    client,
    dbName: db.databaseName,
    uploads,
    env: { ADMIN_EMAIL: 'admin@example.test', ADMIN_PASSWORD: pass },
  });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  url = 'http://127.0.0.1:' + app.server.address().port;
});
after(async () => {
  if (app) {
    app.hub.close();
    await new Promise((resolve) => app.server.close(resolve));
  }
  if (client) await client.close();
  if (replSet) await replSet.stop();
  if (uploads) await fs.rm(uploads, { recursive: true, force: true });
});
class Browser {
  cookie = '';
  csrf = '';
  async request(route, fields) {
    const headers = { cookie: this.cookie };
    const opts = { redirect: 'manual', headers };
    if (fields) {
      opts.method = 'POST';
      if (fields instanceof FormData) {
        fields.set('_csrf', this.csrf);
        opts.body = fields;
      } else opts.body = new URLSearchParams({ _csrf: this.csrf, ...fields });
    }
    const response = await fetch(url + route, opts);
    const cookie = response.headers.get('set-cookie');
    if (cookie) this.cookie = cookie.split(';')[0];
    return response;
  }
  async page(route) {
    const res = await this.request(route);
    const page = await res.text();
    assert.equal(res.status, 200, route + ' ' + page.slice(0, 100));
    this.csrf = page.match(/name="csrf-token" content="([^"]+)"/)?.[1];
    assert.ok(this.csrf, route);
    assert.doesNotMatch(page, /th:(action|href|text|attr)=|<%/);
    return page;
  }
  async saveTheme(route, theme) {
    const response = await fetch(url + route, {
      method: 'POST',
      headers: { cookie: this.cookie, Accept: 'application/json' },
      body: new URLSearchParams({ _csrf: this.csrf, theme }),
      redirect: 'error',
    });
    assert.deepEqual(await response.json(), { theme });
  }
  async submit(route, fields, to) {
    const res = await this.request(route, fields);
    assert.equal(res.status, 302, route + ' ' + (await res.text()));
    assert.equal(res.headers.get('location'), to, route);
  }
  async register(name) {
    await this.page('/auth?register=true');
    const email = name + '@example.test';
    await this.submit('/auth/register', { username: name, email, password: pass }, '/auth');
    await this.submit('/auth/login', { username: email, password: pass }, '/home');
    await this.page('/home');
    this.id = (await db.collection('users').findOne({ email }))._id;
  }
  async api(route, fields) {
    const res = await this.request('/api/' + route, fields);
    assert.equal(res.status, 200, route);
    return res.json();
  }
  async socket() {
    const socket = new WebSocket(url.replace('http', 'ws') + '/ws', {
      origin: url,
      headers: { Cookie: this.cookie },
    });
    await once(socket, 'open');
    return socket;
  }
}
const nextMessage = async (socket) =>
  JSON.parse((await once(socket, 'message', { signal: AbortSignal.timeout(5000) }))[0].toString());

test('sign-in, bcrypt accounts, existing numeric counters and all member views', async () => {
  const browser = new Browser();
  assert.match(await browser.page('/'), /Your world/);
  assert.equal((await browser.request('/home')).status, 302);
  assert.equal((await browser.request('/auth/login', { _csrf: 'invalid' })).status, 403);
  await browser.register('Owner');
  assert.ok(browser.id > 99);
  for (const route of ['home', 'feed', 'friends', 'settings', 'profile', 'notifications', 'dm', 'posts']) {
    const page = await browser.page('/' + route);
    assert.match(page, /id="nav-links"/);
    assert.match(page, /href="\/feed"[^>]*>\s*<svg[^>]*>.*?<\/svg>Feed\s*<\/a>/);
    if (route === 'home') {
      assert.match(page, /action="\/posts" method="post" enctype="multipart\/form-data"/);
      assert.match(page, /name="media"/);
      assert.match(page, /name="place"/);
      assert.match(page, /aria-controls="gallery"/);
      assert.doesNotMatch(page, /aria-label="Add MAAS AI"/);
    }
    assert.doesNotMatch(page, /\bExplore\b/i);
    if (route === 'feed') {
      assert.match(page, /<title>Feed - Expressify<\/title>/);
      assert.match(page, /href="\/feed" class="nav-item active"/);
      assert.match(page, /action="\/feed"/);
    }
  }
  await browser.saveTheme('/settings/theme', 'unite');
  assert.match(await browser.page('/settings'), /data-theme="unite"/);
  await browser.submit('/settings/theme', { theme: 'dark' }, '/settings#appearance');
  assert.match(await browser.page('/settings'), /data-theme="dark"/);
  await browser.submit(
    '/settings/account',
    { username: 'Owner', email: 'owner2@example.test', bio: 'Hello' },
    '/settings',
  );
  assert.match(await browser.page('/profile'), /Hello/);
  await browser.submit(
    '/settings/password',
    { current_password: pass, new_password: pass + '!', confirm_password: pass + '!' },
    '/settings#password',
  );
  await browser.submit('/logout', {}, '/');
  await browser.page('/auth');
  await browser.submit('/auth/login', { username: 'owner2@example.test', password: pass + '!' }, '/home');
});
test('the composer publishes immediately, shows the place and keeps older scheduled posts hidden', async () => {
  const member = new Browser();
  await member.register('Traveller');
  const page = await member.page('/posts');
  assert.doesNotMatch(page, /scheduledTime|datetime-local|schedule post/i);
  for (const field of ['content', 'place', 'media']) assert.ok(page.includes('name="' + field + '"'));
  const submit = async (values) => {
    const body = new FormData();
    body.set('_csrf', member.csrf);
    for (const [key, value] of Object.entries(values)) body.set(key, value);
    return fetch(url + '/posts', {
      method: 'POST',
      headers: { cookie: member.cookie, Accept: 'application/json' },
      body,
    });
  };
  for (const fields of [
    { content: '  ', place: 'Here' },
    { content: 'Hello', place: 'x'.repeat(101) },
  ]) {
    const result = await submit(fields);
    assert.equal(result.status, 400);
    assert.equal((await result.json()).success, false);
  }
  assert.equal(await db.collection('posts').countDocuments({ user: member.id }), 0);
  const before = Date.now();
  const result = await submit({
    content: 'By the sea',
    place: '  Pier <3 & Bay  ',
    createdAt: '1990-01-01',
    scheduledTime: '2098-12-01T11:00',
  });
  assert.equal(result.status, 201);
  assert.equal((await result.json()).success, true);
  const post = await db.collection('posts').findOne({ user: member.id });
  assert.equal(post.place, 'Pier <3 & Bay');
  assert.ok(post.createdAt.getTime() >= before && post.createdAt.getTime() <= Date.now());
  assert.equal(post.scheduledFor, undefined);
  await db.collection('posts').insertOne({
    _id: 90001,
    user: member.id,
    content: 'Scheduled example',
    scheduledFor: new Date('2098-12-01T11:00Z'),
    createdAt: new Date(),
  });
  for (const route of ['/home', '/feed', '/profile']) {
    const html = await member.page(route);
    assert.match(html, /Pier &lt;3 &amp; Bay/);
    assert.doesNotMatch(html, /Scheduled example/);
    assert.match(html, /<summary aria-label="Post options"/);
    for (const action of ['copy', 'report', 'delete'])
      assert.ok(html.includes('data-action="' + action + '"'));
    assert.equal((html.match(/id="post-dialog"/g) || []).length, 1);
    assert.doesNotMatch(html, /Traveller@example\.test/);
  }
  const image = await fs.readFile('public/assets/logo.png');
  const photo = await submit({ media: new Blob([image], { type: 'image/png' }) });
  assert.equal(photo.status, 201);
  assert.equal((await photo.json()).success, true);
  assert.match(await member.page('/home'), /uploads\/posts\//);
});
test('uploads, likes, comments, reports and author permissions', async () => {
  const author = new Browser(),
    reader = new Browser();
  await author.register('Writer');
  await reader.register('Reader');
  const image = await fs.readFile('public/assets/logo.png');
  const form = new FormData();
  form.set('content', 'Photo <hello>');
  form.set('media', new Blob([image], { type: 'image/png' }), 'photo.png');
  await author.submit('/posts', form, '/home');
  const post = await db.collection('posts').findOne({ user: author.id });
  const media = await db.collection('media').findOne({ _id: post.media });
  assert.deepEqual(Buffer.from(await (await fetch(url + media.filePath)).arrayBuffer()), image);
  const photo = new FormData();
  photo.set('profile_picture', form.get('media'));
  await author.submit('/settings/profile-picture', photo, '/settings');
  assert.match(await author.page('/profile'), /uploads\/profiles\//);
  const oldLink = await reader.request('/explore?q=Writer');
  assert.equal(oldLink.status, 301);
  assert.equal(oldLink.headers.get('location'), '/feed?q=Writer');
  const feed = await reader.page('/feed?q=Writer');
  assert.doesNotMatch(feed, /data-action="delete"/);
  assert.match(feed, /data-action="report"/);
  const authorProfile = await reader.page('/profile?id=' + author.id);
  assert.doesNotMatch(authorProfile, /data-action="delete"|Writer@example\.test/);
  assert.match(feed, /Photo &lt;hello&gt;/);
  assert.match(feed, /value="Writer"/);
  assert.doesNotMatch(feed, /Scheduled example/);
  const pid = post._id;
  assert.equal((await reader.api('likes?post_id=' + pid, {})).count, 1);
  assert.equal(
    (await reader.api('comments?action=add&post_id=' + pid, { comment: 'Great' })).comment.content,
    'Great',
  );
  assert.equal((await reader.api('get_comments?post_id=' + pid)).comments.length, 1);
  const comments = await author.page('/notifications?filter=comments');
  assert.match(comments, /commented on your post/);
  assert.match(comments, /“Great”/);
  assert.match(comments, /data-type="comment"/);
  assert.doesNotMatch(comments, /data-type="like"/);
  assert.ok(comments.includes('href="/home#post-' + pid + '"'));
  assert.ok(comments.includes('src="' + media.filePath + '"'));
  const notifications = db.collection('notifications');
  assert.equal(await notifications.countDocuments({ user: author.id, isRead: false }), 1);
  const inbox = await author.page('/notifications');
  assert.match(inbox, /data-type="like"/);
  assert.match(inbox, /aria-label="New"/);
  assert.match(inbox, /aria-label="Earlier"/);
  assert.equal(await notifications.countDocuments({ user: author.id, isRead: false }), 0);
  assert.doesNotMatch(await reader.page('/notifications'), /data-notification-id/);
  assert.equal((await reader.api('report_post', { post_id: pid, reason: 'Spam' })).success, true);
  assert.equal((await reader.request('/api/delete_post', { post_id: pid })).status, 403);
  await author.api('delete_post', { post_id: pid });
  for (const table of ['comments', 'likes'])
    assert.equal(await db.collection(table).countDocuments({ post: pid }), 0);
  assert.equal(await db.collection('report').countDocuments({ contentId: pid }), 0);
  assert.match(await author.page('/notifications'), /No notifications yet/);
});
test('notification history keeps unseen items unread and never exposes another inbox', async () => {
  const visitor = new Browser();
  await visitor.register('Inbox');
  const user = visitor.id;
  const collection = db.collection('notifications');
  await collection.insertMany(
    Array.from({ length: 51 }, (_, index) => ({
      _id: 90000 + index,
      user,
      type: 'like',
      message: 'Event #' + index,
      isRead: false,
      createdAt: new Date(),
    })),
  );
  await collection.insertOne({
    _id: 90100,
    user: user + 1000,
    message: 'Private event',
    isRead: false,
    createdAt: new Date(),
  });
  const first = await visitor.page('/notifications');
  assert.equal((first.match(/data-notification-id/g) || []).length, 50);
  assert.doesNotMatch(first, /Private event|Event #0/);
  assert.match(first, /href="\/notifications\?before=90001"/);
  assert.equal(await collection.countDocuments({ user, isRead: false }), 1);
  const last = await visitor.page('/notifications?before=90001');
  assert.match(last, /Event #0/);
  assert.doesNotMatch(last, /Event #1|Private event/);
  assert.equal(await collection.countDocuments({ user, isRead: false }), 0);
  assert.equal(await collection.countDocuments({ user: user + 1000, isRead: false }), 1);
});
test('friend requests, live chat, typing, MAAS and logout cleanup', async () => {
  const a = new Browser(),
    b = new Browser();
  await a.register('Alice');
  await b.register('Bob');
  await a.api('friend_request?action=send&user_id=' + b.id, {});
  assert.match(await b.page('/friends'), /Accept/);
  const invite = await b.page('/notifications?filter=friends');
  assert.match(invite, /data-response="accept"/);
  assert.match(invite, /data-response="reject"/);
  const request = invite.match(/data-request="(\d+)"/)[1];
  await a.api('friend_request?action=cancel&user_id=' + b.id, {});
  assert.doesNotMatch(await b.page('/notifications'), /data-response=/);
  await a.api('friend_request?action=send&user_id=' + b.id, {});
  const stale = await b.request(
    '/api/friend_request?action=accept&user_id=' + a.id + '&request_id=' + request,
    {},
  );
  assert.equal(stale.status, 409);
  assert.equal((await b.page('/notifications')).match(/data-response="accept"/g).length, 1);
  await b.api('friend_request?action=accept&user_id=' + a.id, {});
  assert.doesNotMatch(await b.page('/notifications'), /data-response=/);
  assert.match(await a.page('/notifications'), /accepted your friend request/);
  const friends = (await a.api('dm/friends')).friends;
  assert.equal(friends[0].username, 'MAAS AI');
  assert.equal(friends[1].id, b.id);
  const s1 = await a.socket(),
    s2 = await b.socket();
  const typing = nextMessage(s2);
  s1.send(JSON.stringify({ type: 'typing', receiverId: b.id, typing: true }));
  assert.equal((await typing).payload.senderId, a.id);
  const echo = nextMessage(s1),
    incoming = nextMessage(s2);
  s1.send(JSON.stringify({ type: 'message', receiverId: b.id, content: 'Hey Bob' }));
  assert.equal((await echo).payload.content, 'Hey Bob');
  assert.equal((await incoming).payload.senderName, 'Alice');
  assert.equal((await b.api('dm/history?friendId=' + a.id)).messages.length, 1);
  const messages = [];
  s1.on('message', (m) => messages.push(JSON.parse(m)));
  s1.send(JSON.stringify({ type: 'message', receiverId: friends[0].id, content: 'hi' }));
  for (let i = 0; i < 100 && messages.length < 2; i++) await new Promise((r) => setTimeout(r, 30));
  assert.match(messages[1].payload.content, /Hello, Alice/);
  await a.submit('/logout', {}, '/');
  assert.equal(await db.collection('chat_messages').countDocuments({ sender: friends[0].id }), 0);
  s1.close();
  s2.close();
});
test('admin pages, feature, ban, delete and logout', async () => {
  const admin = new Browser(),
    user = new Browser();
  await user.register('TestUser');
  await user.submit('/posts', { content: 'Example post' }, '/home');
  const post = await db.collection('posts').findOne({ user: user.id });
  assert.equal((await user.request('/admin/dashboard')).status, 302);
  await admin.page('/auth?admin=true');
  await admin.submit('/admin/login', { email: 'admin@example.test', password: pass }, '/admin/dashboard');
  for (const route of [
    'dashboard',
    'users',
    'posts',
    'users/' + user.id,
    'posts/' + post._id,
  ])
    await admin.page('/admin/' + route);
  await admin.submit('/admin/posts/feature', { id: post._id }, '/admin/posts');
  assert.ok((await db.collection('posts').findOne({ _id: post._id })).featured);
  await admin.submit('/admin/users/ban', { id: user.id }, '/admin/users');
  assert.equal((await user.request('/home')).status, 302);
  await admin.submit('/admin/users/delete', { id: user.id }, '/admin/users');
  assert.equal(await db.collection('posts').countDocuments({ user: user.id }), 0);
  await admin.submit('/admin/logout', {}, '/auth');
  const denied = await admin.request('/admin/dashboard');
  assert.equal(denied.status, 302);
  await denied.text();
});

test('admin settings persist by account and password changes revoke other sessions', async () => {
  const admin = new Browser(), other = new Browser();
  const email = 'admin@example.test';
  const settings = '/admin/settings';
  const change = settings + '/password';
  assert.equal((await admin.request(settings)).headers.get('location'), '/auth?admin=true');
  for (const browser of [admin, other]) {
    await browser.page('/auth?admin=true');
    await browser.submit('/admin/login', { email, password: pass }, '/admin/dashboard');
    assert.match(await browser.page(settings), /data-theme="light"/);
  }
  await admin.saveTheme(settings + '/theme', 'dark');
  assert.match(await other.page('/admin/posts'), /data-theme="dark"/);
  await admin.submit(settings + '/theme', { theme: 'invalid' }, settings);
  assert.match(await admin.page(settings), /data-theme="dark"/);
  const replacement = 'Changed-2027';
  const fields = { current: pass, replacement, confirmation: replacement };
  for (const invalid of [{ current: 'wrong' }, { confirmation: 'wrong' }, { replacement: 'weak', confirmation: 'weak' }]) {
    await admin.submit(change, { ...fields, ...invalid }, settings);
    assert.match(await admin.page(settings), /role="alert"/);
  }
  await admin.submit(change, fields, settings);
  assert.match(await admin.page(settings), /Password updated/);
  assert.equal((await other.request(settings)).headers.get('location'), '/auth?admin=true');
  await other.page('/auth?admin=true');
  await other.submit('/admin/login', { email, password: pass }, '/auth?adminError=true');
  await other.submit('/admin/login', { email, password: replacement }, '/admin/dashboard');
  assert.match(await other.page('/admin/dashboard'), /data-theme="dark"/);
});
