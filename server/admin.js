const { Router } = require('express');
const bcrypt = require('bcryptjs');
const { id, password, InputError } = require('./common');
const { publicUser, published, botEmail, pendingPostReports } = require('./store');

const members = { email: { $ne: botEmail } };
const memberFields = { username: 1, email: 1, profilePicture: 1, status: 1, createdAt: 1 };
const pageSize = 15;

function searchParams(query, filters) {
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
  const filter = filters.includes(query.filter) ? query.filter : 'all';
  // Treat punctuation in a name or email as literal text.
  const match = q && new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  return { q, filter, match };
}

function pagination(query, total) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.max(1, Number.parseInt(query.page, 10) || 1));
  return { total, page, pages, skip: (page - 1) * pageSize, limit: pageSize };
}

function admin(store, hub) {
  const routes = Router();
  const { c, counts } = store;
  const list = (filter, { skip = 0, limit }) =>
    store.listPosts(null, { filter, skip, limit, admin: true, summary: true });
  const newest = (filter, { skip = 0, limit }) =>
    c('users').find(filter, { projection: memberFields }).sort({ createdAt: -1, _id: -1 })
      .skip(skip).limit(limit).map(publicUser).toArray();

  routes.use(async (req, res, next) => {
    const account = req.session.adminId && await c('admins').findOne(
      { _id: req.session.adminId },
      { projection: { email: 1, theme: 1, passwordVersion: 1 } },
    );
    if (!account || (account.passwordVersion ?? 0) !== (req.session.adminVersion ?? 0)) {
      delete req.session.adminId;
      delete req.session.adminVersion;
      return res.redirect('/auth?admin=true');
    }
    res.locals.adminTheme = account.theme === 'dark' ? 'dark' : 'light';
    res.locals.adminEmail = account.email;
    next();
  });

  routes.get('/settings', (req, res) => {
    const feedback = req.session.adminFeedback;
    delete req.session.adminFeedback;
    res.render('admin/settings', { feedback });
  });

  function feedback(req, res, message, error = false) {
    req.session.adminFeedback = { message, error };
    res.redirect('/admin/settings');
  }

  routes.post('/settings/theme', async (req, res) => {
    const theme = req.body?.theme;
    if (!['light', 'dark'].includes(theme))
      return feedback(req, res, 'Choose Light or Dark.', true);
    await c('admins').updateOne({ _id: req.session.adminId }, { $set: { theme } });
    if (req.get('Accept') === 'application/json') return res.json({ theme });
    feedback(req, res, 'Theme saved.');
  });

  routes.post('/settings/password', async (req, res) => {
    const { current, replacement, confirmation } = req.body || {};
    const account = await c('admins').findOne({ _id: req.session.adminId });
    const version = req.session.adminVersion ?? 0;
    if (!account || version !== (account.passwordVersion ?? 0) ||
        typeof current !== 'string' || !(await bcrypt.compare(current, account.password)))
      return feedback(req, res, 'Current password is incorrect.', true);
    if (replacement !== confirmation)
      return feedback(req, res, 'The new passwords do not match.', true);
    try {
      password(replacement);
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      return feedback(req, res, error.message, true);
    }
    if (await bcrypt.compare(replacement, account.password))
      return feedback(req, res, 'Choose a different password.', true);
    const result = await c('admins').updateOne(
      { _id: account._id, password: account.password },
      { $set: { password: await bcrypt.hash(replacement, 12) }, $inc: { passwordVersion: 1 } },
    );
    if (!result.modifiedCount) return res.redirect('/admin/login');
    req.session.adminVersion = version + 1;
    feedback(req, res, 'Password updated. Other admin sessions have been signed out.');
  });

  routes.get(['/', '/dashboard'], async (req, res) => {
    const visible = published();
    const [totalUsers, totalPosts, totalReports, recentUsers, recentPosts] = await Promise.all([
      c('users').countDocuments(members),
      c('posts').countDocuments(visible),
      c('report').countDocuments(pendingPostReports),
      newest(members, { limit: 5 }),
      list(visible, { limit: 5 }),
    ]);
    res.render('admin/dashboard', { totalUsers, totalPosts, totalReports, recentUsers, recentPosts });
  });
  routes.get('/users', async (req, res) => {
    const { q, filter, match } = searchParams(req.query, ['active', 'banned']);
    const where = { ...members };
    if (match) where.$or = [{ username: match }, { email: match }];
    if (filter !== 'all') where.status = filter;
    const pager = pagination(req.query, await c('users').countDocuments(where));
    const users = await newest(where, pager);
    const postCounts = await counts('posts', 'user', users.map(user => user.id), published());
    res.render('admin/users', { users, postCounts, q, filter, pager });
  });
  routes.get('/users/:id', async (req, res) => {
    const user = await c('users').findOne({ _id: id(req.params.id), ...members }, { projection: memberFields });
    if (!user) return res.redirect('/admin/users');
    const where = { user: user._id, ...published() };
    const pager = pagination(req.query, await c('posts').countDocuments(where));
    res.render('admin/user-profile', { user: publicUser(user), posts: await list(where, pager), pager });
  });
  routes.post('/users/ban', async (req, res) => {
    const uid = id(req.body.id);
    const user = await c('users').findOne({ _id: uid, ...members });
    if (user) {
      const status = user.status === 'banned' ? 'active' : 'banned';
      await c('users').updateOne({ _id: uid }, { $set: { status, updatedAt: new Date() } });
      if (status === 'banned') hub.disconnectUser(uid);
    }
    res.redirect('/admin/users');
  });
  routes.post('/users/delete', async (req, res) => {
    const uid = id(req.body.id);
    await store.removeUser(uid);
    hub.disconnectUser(uid);
    res.redirect('/admin/users');
  });
  routes.get('/posts', async (req, res) => {
    const { q, filter, match } = searchParams(req.query, ['reported', 'featured']);
    const where = published();
    if (filter === 'featured') where.featured = true;
    if (filter === 'reported')
      where._id = { $in: await c('report').distinct('contentId', pendingPostReports) };
    if (match) {
      const authors = await c('users').distinct('_id', { username: match });
      where.$and = [{ $or: [{ content: match }, { place: match }, { user: { $in: authors } }] }];
    }
    const pager = pagination(req.query, await c('posts').countDocuments(where));
    res.render('admin/posts', { posts: await list(where, pager), q, filter, pager });
  });
  routes.get('/posts/:id', async (req, res) => {
    const postId = id(req.params.id);
    const [posts, reasons] = await Promise.all([
      store.listPosts(null, { filter: { _id: postId }, admin: true }),
      c('report').aggregate([
        { $match: { ...pendingPostReports, contentId: postId } },
        { $group: { _id: '$reason', count: { $sum: 1 }, latest: { $max: '$_id' } } },
        { $sort: { count: -1, _id: 1 } },
      ]).toArray(),
    ]);
    if (!posts.length) return res.redirect('/admin/posts');
    res.render('admin/post-detail', { post: posts[0], reasons });
  });
  routes.post('/posts/review', async (req, res) => {
    // Leave any reports received since the moderator opened this post pending.
    await c('report').updateMany(
      { ...pendingPostReports, contentId: id(req.body.id), _id: { $lte: id(req.body.through) } },
      { $set: { status: 'reviewed', updatedAt: new Date() } },
    );
    res.redirect('/admin/posts?filter=reported');
  });
  routes.post('/posts/feature', async (req, res) => {
    await c('posts').updateOne({ _id: id(req.body.id) }, [
      { $set: { featured: { $not: ['$featured'] }, updatedAt: '$$NOW' } },
    ]);
    res.redirect('/admin/posts');
  });
  routes.post('/posts/delete', async (req, res) => {
    await store.transaction((session) => store.removePosts([id(req.body.id)], session));
    res.redirect('/admin/posts');
  });
  routes.use((req, res) => res.sendStatus(404));
  return routes;
}
module.exports = { admin };
