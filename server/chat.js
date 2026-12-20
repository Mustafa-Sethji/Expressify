const { WebSocketServer, WebSocket } = require('ws');
const { ServerResponse } = require('node:http');
const { Router } = require('express');
const { botEmail, pair } = require('./store');
const { id, text } = require('./common');
const { generateReply } = require('./maas');

const messageDto = (doc, senderName) => ({
  id: doc._id,
  senderId: doc.sender,
  receiverId: doc.receiver,
  content: doc.content,
  createdAt: doc.createdAt,
  senderName,
});
function chat(server, sessions, store, env) {
  const { c, insert } = store;
  const router = Router();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const projection = { username: 1, profilePicture: 1, email: 1 };
  router.get('/friends', async (req, res) => {
    const people = await store.people(req.user.id);
    const friends = people
      .filter((p) => p.user.email === botEmail || p.status === 'FRIENDS')
      .sort((a, b) => Number(b.user.email === botEmail) - Number(a.user.email === botEmail))
      .map(({ user: { id, username, profilePicture } }) => ({ id, username, profilePicture }));
    res.json({ success: true, friends });
  });
  router.get('/history', async (req, res) => {
    const uid = req.user.id,
      other = id(req.query.friendId);
    const friend = await c('users').findOne({ _id: other }, { projection });
    const history = await c('chat_messages')
      .find(pair(uid, other))
      .sort({ createdAt: 1, _id: 1 })
      .toArray();
    res.json({
      success: true,
      messages: history.map((m) => messageDto(m, m.sender === uid ? req.user.username : friend?.username)),
    });
  });
  function disconnect(sessionId) {
    for (const socket of wss.clients)
      if (socket.sessionId === sessionId) socket.close(1008, 'Session ended');
  }
  function disconnectUser(uid) {
    for (const socket of wss.clients) if (socket.uid === uid) socket.close(1008, 'Account unavailable');
  }
  function send(uid, type, payload) {
    const packet = JSON.stringify({ type, payload });
    for (const socket of wss.clients) {
      if (socket.uid === uid && socket.readyState === WebSocket.OPEN) socket.send(packet);
    }
  }
  async function handle(socket, raw) {
    const event = JSON.parse(raw.toString());
    if (!['typing', 'message'].includes(event.type)) return;
    const uid = socket.uid,
      other = id(event.receiverId);
    if (uid === other) return;
    const [sender, receiver] = await Promise.all(
      [uid, other].map((_id) => c('users').findOne({ _id, status: 'active' }, { projection })),
    );
    if (!sender || !receiver || socket.readyState !== WebSocket.OPEN) return;
    const isBot = receiver.email === botEmail;
    if (!isBot && !(await c('friend_requests').findOne({ ...pair(uid, other), status: 'accepted' })))
      return;
    if (event.type === 'typing') {
      if (!isBot)
        send(other, 'typing', { senderId: uid, senderName: sender.username, typing: !!event.typing });
      return;
    }
    const content = text(event.content);
    const doc = await insert('chat_messages', { sender: uid, receiver: other, content, isRead: false });
    const msg = messageDto(doc, sender.username);
    send(uid, 'message', msg);
    if (!isBot) return send(other, 'message', msg);
    const reply = await generateReply(content, sender.username, env);
    // A logout clears the bot conversation, including any outstanding request.
    if (!(await c('chat_messages').findOne({ _id: doc._id, sender: uid, receiver: other }))) return;
    const row = await insert('chat_messages', {
      sender: other,
      receiver: uid,
      content: reply,
      isRead: false,
    });
    send(uid, 'message', messageDto(row, receiver.username));
  }
  server.on('upgrade', (req, connection, head) => {
    if (
      req.url !== '/ws' ||
      !['http://' + req.headers.host, 'https://' + req.headers.host].includes(req.headers.origin)
    )
      return connection.destroy();
    sessions(req, new ServerResponse(req), async (err) => {
      if (err || !req.session?.userId) return connection.destroy();
      try {
        const uid = req.session.userId;
        if (!(await c('users').findOne({ _id: uid, status: 'active' }, { projection })))
          return connection.destroy();
        wss.handleUpgrade(req, connection, head, (socket) => {
          socket.uid = uid;
          socket.sessionId = req.sessionID;
          const expiry = setTimeout(() => socket.close(1008, 'Session expired'), req.session.cookie.maxAge);
          socket.on('close', () => clearTimeout(expiry));
          socket.on('error', () => socket.terminate());
          socket.on('message', (raw) =>
            handle(socket, raw).catch(() => send(uid, 'error', 'Could not send message.')),
          );
        });
      } catch {
        connection.destroy();
      }
    });
  });
  return {
    router,
    disconnect,
    disconnectUser,
    close() {
      for (const socket of wss.clients) socket.terminate();
      wss.close();
    },
  };
}
module.exports = { chat };
