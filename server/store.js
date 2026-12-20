const { Long } = require('mongodb');
const bcrypt = require('bcryptjs');
const { randomUUID } = require('node:crypto');

const botEmail = 'maas@expressify.com';
const pendingPostReports = { contentType: 'post', status: 'pending' };
const publicUser = ({ _id, password, _class, ...fields }) => ({ id: _id, ...fields });
const pair = (a, b) => ({
  $or: [
    { sender: a, receiver: b },
    { sender: b, receiver: a },
  ],
});
const published = () => ({ $or: [{ scheduledFor: null }, { scheduledFor: { $lte: new Date() } }] });
const defaults = {
  status: 'active',
  theme: 'light',
  profilePicture: 'assets/avatar.svg',
  privateAccount: false,
  showActivity: true,
};

// Names, reference fields and numeric counters match the original Atlas collections.
const indexes = {
  users: [[{ email: 1 }, true, 'email'], [{ username: 1 }, true, 'username'], [{ createdAt: -1 }]],
  admins: [[{ email: 1 }, true, 'email']],
  posts: [[{ user: 1, createdAt: -1 }], [{ createdAt: -1 }]],
  likes: [[{ post: 1, user: 1 }, true]],
  comments: [[{ post: 1, createdAt: -1 }]],
  comment_likes: [[{ comment: 1, user: 1 }, true]],
  media: [[{ user: 1 }, false, 'user']],
  post_hashtags: [[{ post: 1 }, false, 'post']],
  notifications: [[{ user: 1, createdAt: -1 }]],
  friend_requests: [[{ sender: 1, receiver: 1 }, true], [{ receiver: 1, status: 1 }]],
  chat_messages: [[{ sender: 1, receiver: 1, createdAt: -1 }]],
  settings: [[{ user: 1 }, true, 'user']],
  admin_notifications: [[{ postId: 1 }, false, 'postId']],
  report: [[{ contentType: 1, contentId: 1, reporterId: 1 }, true]],
};

function createStore(client, dbName) {
  const db = client.db(dbName);
  const c = (name) => db.collection(name);
  async function insert(name, fields, session) {
    // Never reuse an allocated ID, including when a transaction rolls back.
    const counter = await c('counters').findOneAndUpdate(
      { _id: name },
      { $inc: { value: Long.ONE } },
      { upsert: true, returnDocument: 'after' },
    );
    const doc = { ...fields, _id: counter.value, createdAt: new Date() };
    await c(name).insertOne(doc, { session });
    return doc;
  }
  const transaction = (work) =>
    client.withSession((session) => session.withTransaction(() => work(session)));
  async function init(env) {
    const existing = new Set(
      (await db.listCollections({}, { nameOnly: true }).toArray()).map((x) => x.name),
    );
    for (const [name, defs] of Object.entries(indexes)) {
      const old = existing.has(name) ? await c(name).indexes() : [];
      for (const [key, unique, indexName] of defs) {
        if (old.some((i) => JSON.stringify(i.key) === JSON.stringify(key) && (!unique || i.unique)))
          continue;
        await c(name).createIndex(key, {
          ...(unique ? { unique: true } : {}),
          ...(indexName ? { name: indexName } : {}),
        });
      }
    }
    if (!(await c('users').findOne({ email: botEmail }))) {
      await insert('users', {
        ...defaults,
        email: botEmail,
        username: 'MAAS AI',
        profilePicture: 'assets/mark.svg',
        password: await bcrypt.hash(randomUUID(), 12),
        updatedAt: new Date(),
      });
    }
    if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD && !(await c('admins').findOne({ email: env.ADMIN_EMAIL }))) {
      await insert('admins', {
        email: env.ADMIN_EMAIL,
        password: await bcrypt.hash(env.ADMIN_PASSWORD, 12),
        name: 'Admin User',
        role: 'superadmin',
      });
    }
  }
  async function counts(name, field, ids, filter = {}) {
    const rows = await c(name)
      .aggregate([
        { $match: { ...filter, [field]: { $in: ids } } },
        { $group: { _id: '$' + field, total: { $sum: 1 } } },
      ])
      .toArray();
    return Object.fromEntries(rows.map((r) => [r._id, r.total]));
  }
  async function listPosts(viewer, { filter = {}, sample, skip = 0, limit = 0, admin = false, summary = false } = {}) {
    const rows = sample
      ? await c('posts')
          .aggregate([{ $match: filter }, { $sample: { size: sample } }])
          .toArray()
      : await c('posts').find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).toArray();
    if (!rows.length) return [];
    const ids = rows.map((p) => p._id);
    const [authors, media, likes, comments, mine, reports] = await Promise.all([
      c('users')
        .find({ _id: { $in: rows.map((p) => p.user) } }, { projection: { username: 1, profilePicture: 1 } })
        .toArray(),
      c('media')
        .find({ _id: { $in: rows.map((p) => p.media).filter(Boolean) } })
        .toArray(),
      summary ? {} : counts('likes', 'post', ids),
      summary ? {} : counts('comments', 'post', ids),
      viewer ? c('likes').distinct('post', { user: viewer, post: { $in: ids } }) : [],
      admin ? counts('report', 'contentId', ids, summary ? pendingPostReports : { contentType: 'post' }) : {},
    ]);
    const users = new Map(authors.map((u) => [u._id, publicUser(u)]));
    const files = new Map(media.map((m) => [m._id, m]));
    const liked = new Set(mine);
    return rows
      .filter((p) => users.has(p.user))
      .map((p) => {
        const user = users.get(p.user),
          file = files.get(p.media);
        return {
          id: p._id,
          user,
          userId: p.user,
          username: user.username,
          profilePicture: user.profilePicture,
          content: p.content,
          place: p.place || '',
          createdAt: p.createdAt,
          featured: !!p.featured,
          media: file,
          filePath: file?.filePath,
          fileType: file?.fileType,
          userLiked: liked.has(p._id),
          likeCount: likes[p._id] || 0,
          commentCount: comments[p._id] || 0,
          reportCount: reports[p._id] || 0,
        };
      });
  }
  async function people(id, query = '') {
    const [all, requests] = await Promise.all([
      c('users')
        .find({ _id: { $ne: id } }, { projection: { username: 1, profilePicture: 1, bio: 1, email: 1 } })
        .sort({ username: 1 })
        .toArray(),
      c('friend_requests')
        .find({ $or: [{ sender: id }, { receiver: id }] })
        .toArray(),
    ]);
    const status = new Map();
    for (const row of requests) {
      const sent = row.sender === id;
      status.set(
        sent ? row.receiver : row.sender,
        row.status === 'accepted' ? 'FRIENDS' : sent ? 'PENDING_SENT' : 'PENDING_RECEIVED',
      );
    }
    return all
      .filter((u) => u.username.toLowerCase().includes(query.toLowerCase()))
      .map((u) => ({ user: publicUser(u), status: status.get(u._id) || 'NONE' }));
  }
  const friendCount = (id) =>
    c('friend_requests').countDocuments({ status: 'accepted', $or: [{ sender: id }, { receiver: id }] });
  const notify = (user, type, message, relatedUserId, postId, session, references = {}) =>
    insert('notifications', { user, type, message, relatedUserId, postId, ...references, isRead: false }, session);
  async function removeComments(filter, session) {
    const ids = await c('comments')
      .find(filter, { session, projection: { _id: 1 } })
      .map((row) => row._id)
      .toArray();
    if (!ids.length) return;
    await c('comment_likes').deleteMany({ comment: { $in: ids } }, { session });
    await c('report').deleteMany({ contentType: 'comment', contentId: { $in: ids } }, { session });
    await c('comments').deleteMany({ _id: { $in: ids } }, { session });
  }
  async function removePosts(ids, session) {
    if (!ids.length) return;
    const matches = { $in: ids };
    await removeComments({ post: matches }, session);
    for (const name of ['likes', 'post_hashtags']) await c(name).deleteMany({ post: matches }, { session });
    for (const name of ['notifications', 'admin_notifications'])
      await c(name).deleteMany({ postId: matches }, { session });
    await c('report').deleteMany({ contentType: 'post', contentId: matches }, { session });
    await c('posts').deleteMany({ _id: matches }, { session });
  }
  async function removeUser(id) {
    await transaction(async (session) => {
      const user = await c('users').findOne({ _id: id }, { session });
      if (!user || user.email === botEmail) return;
      const ids = await c('posts')
        .find({ user: id }, { session, projection: { _id: 1 } })
        .map((p) => p._id)
        .toArray();
      await removePosts(ids, session);
      await removeComments({ user: id }, session);
      for (const name of ['comment_likes', 'likes', 'media', 'settings'])
        await c(name).deleteMany({ user: id }, { session });
      await c('report').deleteMany(
        { $or: [{ reporterId: id }, { contentType: 'user', contentId: id }] },
        { session },
      );
      await c('friend_requests').deleteMany({ $or: [{ sender: id }, { receiver: id }] }, { session });
      await c('notifications').deleteMany({ $or: [{ user: id }, { relatedUserId: id }] }, { session });
      for (const key of ['sender', 'receiver'])
        await c('chat_messages').updateMany({ [key]: id }, { $unset: { [key]: '' } }, { session });
      await c('users').deleteOne({ _id: id }, { session });
    });
  }
  return {
    db,
    c,
    init,
    insert,
    transaction,
    counts,
    listPosts,
    people,
    friendCount,
    notify,
    removeComments,
    removePosts,
    removeUser,
  };
}
module.exports = { createStore, publicUser, botEmail, pendingPostReports, defaults, pair, published };
