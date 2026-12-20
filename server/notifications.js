const { id } = require('./common');
const { published } = require('./store');

const pageSize = 50;
const filters = {
  all: [],
  likes: ['like'],
  comments: ['comment'],
  friends: ['friend_request', 'friend_accepted'],
};

function notifications({ c }) {
  // Look up each set of referenced documents in one query for the whole page.
  async function byId(collection, ids, projection, condition = {}) {
    const unique = [...new Set(ids.filter(Number.isSafeInteger))];
    if (!unique.length) return new Map();
    const rows = await c(collection)
      .find({ _id: { $in: unique }, ...condition }, { projection })
      .toArray();
    return new Map(rows.map((row) => [row._id, row]));
  }

  return async (req, res) => {
    const user = req.user.id;
    const key = req.query.filter;
    const filter = typeof key === 'string' && Object.hasOwn(filters, key) ? key : 'all';
    const query = { user };
    if (filters[filter].length) query.type = { $in: filters[filter] };
    // Monotonically increasing IDs keep older pages stable as new activity arrives.
    if (req.query.before) query._id = { $lt: id(req.query.before) };
    const rows = await c('notifications')
      .find(query)
      .sort({ _id: -1 })
      .limit(pageSize + 1)
      .toArray();
    const hasMore = rows.length > pageSize;
    if (hasMore) rows.pop();

    const senders = rows.filter((n) => n.type === 'friend_request').map((n) => n.relatedUserId);
    const [actors, posts, comments, requests] = await Promise.all([
      byId(
        'users',
        rows.map((n) => n.relatedUserId),
        { username: 1, profilePicture: 1 },
      ),
      byId(
        'posts',
        rows.map((n) => n.postId),
        { media: 1, content: 1 },
        { user, ...published() },
      ),
      byId(
        'comments',
        rows.map((n) => n.commentId),
        { post: 1, user: 1, content: 1 },
      ),
      senders.length
        ? c('friend_requests')
            .find({ receiver: user, sender: { $in: senders }, status: 'pending' })
            .toArray()
        : [],
    ]);
    const media = await byId(
      'media',
      [...posts.values()].map((p) => p.media),
      { fileType: 1, filePath: 1 },
      { user },
    );
    const pending = new Map(requests.map((r) => [r.sender, r]));
    const items = rows.map((n) => {
      const actor = actors.get(n.relatedUserId);
      const post = posts.get(n.postId);
      const comment = comments.get(n.commentId);
      const file = media.get(post?.media);
      const request = pending.get(n.relatedUserId);
      // Older notifications predate request IDs. Only the newest matching invite is actionable.
      const canRespond =
        n.type === 'friend_request' &&
        actor &&
        request &&
        (n.requestId ? n.requestId === request._id : n.createdAt >= request.createdAt);
      if (canRespond) pending.delete(n.relatedUserId);
      const quote =
        post && comment && comment.post === post._id && comment.user === n.relatedUserId
          ? comment.content
          : '';
      return {
        id: n._id,
        type: n.type,
        message: n.message,
        createdAt: n.createdAt,
        fresh: n.isRead === false,
        actor,
        postId: post?._id,
        preview: quote ? '“' + quote.slice(0, 160) + '”' : post?.content?.slice(0, 160),
        image: file?.fileType?.startsWith('image/') ? file.filePath : null,
        video: file?.fileType?.startsWith('video/'),
        requestId: canRespond ? request._id : null,
      };
    });

    const unread = items.filter((item) => item.fresh).map((item) => item.id);
    if (unread.length && req.method === 'GET') {
      await c('notifications').updateMany(
        { user, _id: { $in: unread }, isRead: false },
        { $set: { isRead: true } },
      );
      res.locals.unreadCount = Math.max(0, res.locals.unreadCount - unread.length);
    }
    const base = filter === 'all' ? '/notifications' : '/notifications?filter=' + filter;
    res.render('notifications', {
      items,
      filter,
      newest: req.query.before ? base : null,
      older: hasMore ? base + (filter === 'all' ? '?' : '&') + 'before=' + items.at(-1).id : null,
    });
  };
}

module.exports = { notifications };
