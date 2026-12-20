const { Router } = require('express');
const path = require('node:path');
const fs = require('node:fs');
const { InputError, id, text } = require('./common');
const { pair, published } = require('./store');
const { withUpload } = require('./files');

const blocked = fs
  .readFileSync(path.join(__dirname, 'banned-words.txt'), 'utf8')
  .toLowerCase()
  .split(/\r?\n/)
  .map((word) => word.trim())
  .filter((word) => word && !word.startsWith('#'));
const reasons = [
  'Spam',
  'Harassment or bullying',
  'Hate speech',
  'Nudity or sexual content',
  'Violence or dangerous acts',
  'Misinformation',
  'Other',
];

function community(store, uploads) {
  const router = Router();
  const { c, transaction, insert, notify } = store;
  router.post('/posts', async (req, res) => {
    const caption = req.body?.content ?? '';
    const location = req.body?.place ?? '';
    if (typeof caption !== 'string' || caption.length > 8000)
      throw new InputError('Use up to 8,000 characters for your caption.');
    if (typeof location !== 'string' || location.length > 100 || /[\r\n]/.test(location))
      throw new InputError('Use a single line of up to 100 characters for the place.');
    const content = caption.trim();
    const place = location.trim();
    if (!content && !req.file) throw new InputError('Add a photo, video or caption to post.');
    const normalized = (content + '\n' + place).toLowerCase();
    if (blocked.some((word) => normalized.includes(word)))
      throw new InputError('Your post violates our content guidelines.');
    const user = req.user.id;
    await withUpload(uploads, 'posts', req.file, (file) =>
      transaction(async (session) => {
        const media = file ? (await insert('media', { user, ...file }, session))._id : null;
        return insert(
          'posts',
          { content, place, user, media, featured: false, updatedAt: new Date() },
          session,
        );
      }),
    );
    if (req.accepts(['html', 'json']) === 'json') return res.status(201).json({ success: true });
    res.redirect('/home');
  });
  async function findPost(value, session) {
    const post = await c('posts').findOne({ _id: id(value), ...published() }, { session });
    if (!post) throw new InputError('Post not found.', 404);
    return post;
  }
  router.post('/api/likes', async (req, res) => {
    const user = req.user.id;
    const result = await transaction(async (session) => {
      const post = await findPost(req.query.post_id, session);
      const filter = { user, post: post._id };
      const existing = await c('likes').findOne(filter, { session });
      if (existing) await c('likes').deleteOne(filter, { session });
      else {
        await insert('likes', filter, session);
        if (user !== post.user)
          await notify(post.user, 'like', req.user.username + ' liked your post', user, post._id, session);
      }
      return { liked: !existing, count: await c('likes').countDocuments({ post: post._id }, { session }) };
    });
    res.json({ success: true, ...result });
  });
  const commentDto = (row, user, viewer) => ({
    id: row._id,
    postId: row.post,
    userId: row.user,
    username: user.username,
    profilePicture: user.profilePicture,
    comment: row.content,
    content: row.content,
    createdAt: row.createdAt,
    canDelete: row.user === viewer,
  });
  router.get('/api/get_comments', async (req, res) => {
    const post = await findPost(req.query.post_id);
    const rows = await c('comments').find({ post: post._id }).sort({ createdAt: -1 }).toArray();
    const authors = await c('users')
      .find({ _id: { $in: rows.map((r) => r.user) } }, { projection: { username: 1, profilePicture: 1 } })
      .toArray();
    const users = new Map(authors.map((u) => [u._id, u]));
    res.json({
      success: true,
      comments: rows
        .filter((r) => users.has(r.user))
        .map((r) => commentDto(r, users.get(r.user), req.user.id)),
    });
  });
  router.post('/api/comments', async (req, res) => {
    const user = req.user.id;
    const action = req.query.action || req.body.action;
    if (action === 'delete') {
      await transaction((session) =>
        store.removeComments({ _id: id(req.body.comment_id || req.query.comment_id), user }, session),
      );
      return res.json({ success: true });
    }
    if (action !== 'add') throw new InputError('Unknown action.');
    const content = text(req.body.comment);
    const row = await transaction(async (session) => {
      const post = await findPost(req.query.post_id || req.body.post_id, session);
      const comment = await insert(
        'comments',
        { post: post._id, user, content, updatedAt: new Date() },
        session,
      );
      if (user !== post.user)
        await notify(
          post.user,
          'comment',
          req.user.username + ' commented on your post',
          user,
          post._id,
          session,
          { commentId: comment._id },
        );
      return comment;
    });
    res.json({ success: true, comment: commentDto(row, req.user, user) });
  });
  router.post('/api/delete_post', async (req, res) => {
    const post = id(req.body.post_id);
    await transaction(async (session) => {
      if (!(await c('posts').findOne({ _id: post, user: req.user.id }, { session })))
        throw new InputError('Only the author can delete this post.', 403);
      await store.removePosts([post], session);
    });
    res.json({ success: true });
  });
  router.post('/api/report_post', async (req, res) => {
    const reason = text(req.body.reason, 100);
    if (!reasons.includes(reason)) throw new InputError('Choose a report reason.');
    await transaction(async (session) => {
      const post = await findPost(req.body.post_id, session);
      const target = { contentType: 'post', contentId: post._id };
      const reporterId = req.user.id;
      if (await c('report').findOne({ ...target, reporterId }, { session }))
        throw new InputError('You already reported this post.');
      await insert(
        'report',
        { ...target, reporterId, reason, status: 'pending', updatedAt: new Date() },
        session,
      );
      const count = await c('report').countDocuments(target, { session });
      if (count >= 5) {
        const admins = await c('admins')
          .find({}, { session, projection: { _id: 1 } })
          .toArray();
        for (const admin of admins)
          await insert(
            'admin_notifications',
            {
              admin: admin._id,
              type: 'post_report_threshold',
              postId: post._id,
              message: 'Post ' + post._id + ' received ' + count + ' reports.',
              isRead: false,
            },
            session,
          );
      }
    });
    res.json({ success: true, message: 'Thanks for your report. Our team will review this post.' });
  });
  router.post('/api/friend_request', async (req, res) => {
    const user = req.user.id,
      other = id(req.query.user_id),
      action = req.query.action;
    const status = await transaction(async (session) => {
      if (user === other || !(await c('users').findOne({ _id: other }, { session })))
        throw new InputError('Invalid member.');
      const relation = await c('friend_requests').findOne(pair(user, other), { session });
      if (action === 'send' && !relation) {
        const request = await insert(
          'friend_requests',
          { sender: user, receiver: other, status: 'pending', updatedAt: new Date() },
          session,
        );
        await notify(
          other,
          'friend_request',
          req.user.username + ' sent you a friend request',
          user,
          null,
          session,
          { requestId: request._id },
        );
        return 'sent';
      }
      if (!relation || (req.query.request_id && id(req.query.request_id) !== relation._id))
        throw new InputError('This friend request is no longer available.', 409);
      const incoming = relation.receiver === user,
        pending = relation.status === 'pending';
      if (action === 'accept' && incoming && pending) {
        await c('friend_requests').updateOne(
          { _id: relation._id },
          { $set: { status: 'accepted', updatedAt: new Date() } },
          { session },
        );
        await notify(
          other,
          'friend_accepted',
          req.user.username + ' accepted your friend request',
          user,
          null,
          session,
        );
        return 'accepted';
      }
      if (
        (pending && action === (incoming ? 'reject' : 'cancel')) ||
        (action === 'unfriend' && relation.status === 'accepted')
      ) {
        await c('friend_requests').deleteOne({ _id: relation._id }, { session });
        return pending ? 'cancelled' : 'unfriended';
      }
      throw new InputError('Invalid friend action.');
    });
    res.json({ success: 'true', status });
  });
  return router;
}
module.exports = { community };
