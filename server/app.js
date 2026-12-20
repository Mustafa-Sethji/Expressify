const fs = require('node:fs');
const express = require('express');
const session = require('express-session');
const MongoStore = require('connect-mongo');
const bcrypt = require('bcryptjs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { createServer } = require('node:http');
const { promisify } = require('node:util');
const { createStore, publicUser, botEmail, defaults, pair, published } = require('./store');
const { InputError, password, account, id, avatar, formatDate } = require('./common');
const { parse, withUpload } = require('./files');
const { community } = require('./community');
const { notifications } = require('./notifications');
const { admin } = require('./admin');
const { chat } = require('./chat');

const root = path.resolve(__dirname, '..');
function settingsDestination(path) {
  if (path === '/settings/password') return '/settings#password';
  if (path === '/settings/theme') return '/settings#appearance';
  return '/settings';
}
const token = () => randomBytes(32).toString('hex');
async function createApp({
  client,
  dbName = 'NEW_EXPRESSIFY',
  env = {},
  uploads = path.join(root, 'uploads'),
}) {
  const store = createStore(client, dbName);
  await store.init(env);
  const { c, insert } = store;
  const app = express();
  const server = createServer(app);
  app.disable('x-powered-by');
  app.set('view engine', 'ejs');
  app.locals.localCreator = fs.existsSync(path.join(root, 'views/creator.local.ejs'));
  const stickerPath = path.join(root, '.env.sticker');
  const sticker = fs.existsSync(stickerPath)
    ? require('dotenv').parse(fs.readFileSync(stickerPath)).CREATOR_STICKER_WEBP
    : null;
  app.locals.creatorImage = sticker ? '/creator.webp' : '/assets/mark.svg';
  app.set('views', path.join(root, 'views'));
  Object.assign(app.locals, { avatar, formatDate });
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });
  app.use(
    '/uploads',
    express.static(uploads, {
      setHeaders(res) {
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      },
    }),
  );
  if (sticker) {
    const image = Buffer.from(sticker, 'base64');
    app.get('/creator.webp', (req, res) => {
      res.set('Cache-Control', 'no-store').type('image/webp').send(image);
    });
  }
  app.use(express.static(path.join(root, 'public')));
  const sessions = session({
    name: 'expressify.sid',
    secret: env.SESSION_SECRET || token(),
    store: MongoStore.create({ client, dbName, collectionName: 'sessions', touchAfter: 3600 }),
    saveUninitialized: false,
    resave: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 7 * 86400000,
      secure: env.SECURE_COOKIES === 'true',
    },
  });
  const hub = chat(server, sessions, store, env);
  app.use(express.urlencoded({ extended: false, limit: '64kb' }), sessions);
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    req.session.csrf ||= token();
    res.locals.csrf = req.session.csrf;
    res.locals.message = req.session.message || '';
    res.locals.errorMessage = req.session.errorMessage || '';
    if (req.method === 'GET' && !req.path.startsWith('/api/')) {
      delete req.session.message;
      delete req.session.errorMessage;
    }
    next();
  });
  function csrf(req, res, next) {
    if ((req.get('X-XSRF-TOKEN') || req.body?._csrf) !== req.session.csrf)
      return res.status(403).send('Refresh the page and try again.');
    next();
  }
  app.use((req, res, next) => {
    if (req.method !== 'POST') return next();
    if (!req.is('multipart/form-data')) return csrf(req, res, next);
    const field = { '/posts': 'media', '/settings/profile-picture': 'profile_picture' }[req.path];
    if (!field || !req.session.userId) return res.sendStatus(403);
    parse.single(field)(req, res, (err) => (err ? next(err) : csrf(req, res, next)));
  });
  app.get('/', (req, res) => res.render('index'));
  app.get('/explore', (req, res) => res.redirect(301, '/feed' + req.originalUrl.slice(req.path.length)));
  app.get('/auth', (req, res) => {
    const { admin, adminError, register, error, banned } = req.query;
    const mode =
      admin === 'true' || adminError === 'true'
        ? 'admin'
        : ['1', 'true'].includes(register)
          ? 'register'
          : 'login';
    if (req.session.userId && mode !== 'admin') return res.redirect('/home');
    res.render('auth', {
      mode,
      error: error === 'true',
      banned: banned === 'true',
      adminError: adminError === 'true',
    });
  });
  app.post('/auth/register', async (req, res) => {
    const fields = account(req.body);
    await insert('users', {
      ...defaults,
      ...fields,
      password: await bcrypt.hash(password(req.body.password), 12),
      updatedAt: new Date(),
    });
    req.session.message = 'Registration successful. Please log in.';
    res.redirect('/auth');
  });
  async function login(req, res, asAdmin) {
    const email = req.body?.[asAdmin ? 'email' : 'username'];
    const user =
      typeof email === 'string' && (await c(asAdmin ? 'admins' : 'users').findOne({ email: email.trim() }));
    if (
      !user ||
      typeof req.body.password !== 'string' ||
      !(await bcrypt.compare(req.body.password, user.password))
    )
      return res.redirect(asAdmin ? '/auth?adminError=true' : '/auth?error=true');
    if (!asAdmin && user.status !== 'active') return res.redirect('/auth?banned=true');
    const { userId, adminId, adminVersion } = req.session;
    hub.disconnect(req.sessionID);
    await promisify(req.session.regenerate.bind(req.session))();
    req.session.userId = asAdmin ? userId : user._id;
    req.session.adminVersion = asAdmin ? (user.passwordVersion ?? 0) : adminVersion;
    req.session.adminId = asAdmin ? user._id : adminId;
    res.redirect(asAdmin ? '/admin/dashboard' : '/home');
  }
  app.post('/auth/login', (req, res) => login(req, res, false));
  app.post('/admin/login', (req, res) => login(req, res, true));
  app.get('/admin/login', (req, res) =>
    res.redirect(req.session.adminId ? '/admin/dashboard' : '/auth?admin=true'),
  );
  app.post('/admin/logout', (req, res) => {
    delete req.session.adminVersion;
    delete req.session.adminId;
    res.redirect('/auth');
  });
  app.use('/admin', admin(store, hub));
  app.post('/logout', async (req, res) => {
    const uid = req.session.userId;
    hub.disconnect(req.sessionID);
    await promisify(req.session.destroy.bind(req.session))();
    res.clearCookie('expressify.sid');
    if (uid) {
      const bot = await c('users').findOne({ email: botEmail });
      if (bot) await c('chat_messages').deleteMany(pair(uid, bot._id));
    }
    res.redirect('/');
  });
  app.use(async (req, res, next) => {
    const user =
      req.session.userId && (await c('users').findOne({ _id: req.session.userId, status: 'active' }));
    if (!user) {
      delete req.session.userId;
      return req.path.startsWith('/api/')
        ? res.status(401).json({ success: false, message: 'Log in first.' })
        : res.redirect('/auth');
    }
    req.user = res.locals.currentUser = publicUser(user);
    res.locals.currentTheme = user.theme || 'light';
    if (req.method === 'GET' && !req.path.startsWith('/api/'))
      res.locals.unreadCount = await c('notifications').countDocuments({ user: user._id, isRead: false });
    next();
  });
  app.get('/home', async (req, res) => {
    const uid = req.user.id;
    const [posts, postCount, friendCount, people] = await Promise.all([
      store.listPosts(uid, { filter: published() }),
      c('posts').countDocuments({ user: uid }),
      store.friendCount(uid),
      store.people(uid),
    ]);
    res.render('home', {
      posts,
      postCount,
      friendCount,
      suggestedUsers: people.filter((x) => x.status === 'NONE').slice(0, 5),
    });
  });
  app.get('/profile', async (req, res) => {
    const uid = req.query.id ? id(req.query.id) : req.user.id;
    const user = await c('users').findOne({ _id: uid });
    if (!user) return res.redirect('/home');
    const [posts, friendCount] = await Promise.all([
      store.listPosts(req.user.id, { filter: { user: uid, ...published() } }),
      store.friendCount(uid),
    ]);
    res.render('profile', { profileUser: publicUser(user), posts, friendCount });
  });
  app.get(['/feed', '/friends'], async (req, res) => {
    const searchQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (req.path === '/friends')
      return res.render('friends', { searchQuery, users: await store.people(req.user.id, searchQuery) });
    const posts = await store.listPosts(req.user.id, { filter: published(), sample: 10 });
    res.render('feed', {
      searchQuery,
      posts,
      userResults: searchQuery ? await store.people(req.user.id, searchQuery) : null,
    });
  });
  app.get('/notifications', notifications(store));
  for (const page of ['dm', 'settings', 'posts']) app.get('/' + page, (req, res) => res.render(page));
  app.post('/settings/:option', async (req, res) => {
    const body = req.body,
      uid = req.user.id;
    const update = (fields) =>
      c('users').updateOne({ _id: uid }, { $set: { ...fields, updatedAt: new Date() } });
    switch (req.params.option) {
      case 'account':
        await update({ ...account(body), bio: typeof body.bio === 'string' ? body.bio.trim() : '' });
        break;
      case 'password': {
        if (body.new_password !== body.confirm_password)
          throw new InputError('New passwords do not match.');
        const user = await c('users').findOne({ _id: uid });
        if (
          typeof body.current_password !== 'string' ||
          !(await bcrypt.compare(body.current_password, user.password))
        )
          throw new InputError('Current password is incorrect.');
        await update({ password: await bcrypt.hash(password(body.new_password), 12) });
        break;
      }
      case 'theme':
        if (!['light', 'dark', 'unite'].includes(body.theme)) throw new InputError('Unknown theme.');
        await update({ theme: body.theme });
        if (req.get('Accept') === 'application/json') return res.json({ theme: body.theme });
        break;
      case 'privacy':
        await update({ privateAccount: !!body.private_account, showActivity: !!body.show_activity });
        break;
      case 'profile-picture':
        if (!req.file) throw new InputError('Choose an image.');
        await withUpload(uploads, 'profiles', req.file, (file) =>
          update({ profilePicture: file.filePath }),
        );
        break;
      default:
        return res.sendStatus(404);
    }
    req.session.message = 'Settings saved.';
    res.redirect(settingsDestination(req.path));
  });
  app.use('/api/dm', hub.router);
  app.use(community(store, uploads));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const known = err instanceof InputError || err.name === 'MulterError' || err.code === 11000;
    const message =
      err instanceof InputError
        ? err.message
        : err.name === 'MulterError'
          ? 'Check the upload (10 MB maximum).'
          : err.code === 11000
            ? 'That entry already exists.'
            : 'Could not complete the request.';
    if (!known) console.error('Request error', req.method, req.route?.path, err.name, err.code);
    const status = err.status || (known ? 400 : 500);
    if (req.originalUrl.startsWith('/api/') || (req.path === '/posts' && req.accepts(['html', 'json']) === 'json'))
      return res.status(status).json({ success: false, message, error: message });
    if (known && req.session && req.method === 'POST') {
      req.session.errorMessage = message;
      if (req.originalUrl === '/auth/register') return res.redirect('/auth?register=true');
      if (req.originalUrl.startsWith('/settings/')) return res.redirect(settingsDestination(req.path));
      if (req.originalUrl === '/posts') return res.redirect('/posts');
    }
    res.status(status).send(message);
  });
  return { server, store, hub };
}
module.exports = { createApp };
