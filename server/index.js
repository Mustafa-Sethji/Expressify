const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
const { MongoClient } = require('mongodb');
const { createApp } = require('./app');

async function main() {
  const { MONGODB_URI, PORT = '8080', HOST = '127.0.0.1' } = process.env;
  const missing = ['MONGODB_URI', 'SESSION_SECRET', 'MAAS_GEMINI_API_KEY'].filter(
    (key) => !process.env[key]?.trim(),
  );
  if (missing.length) {
    console.error('Missing configuration in .env:', missing.join(', '));
    process.exit(1);
  }
  const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
  await client.connect();
  const { server, hub } = await createApp({ client, env: process.env });
  server.once('error', (err) => {
    console.error('HTTP server could not start:', err.code);
    process.exit(1);
  });
  server.listen(Number(PORT), HOST, () =>
    console.log('Expressify · Express · NEW_EXPRESSIFY · http://' + HOST + ':' + server.address().port),
  );
  function stop() {
    hub.close();
    server.close(async () => {
      await client.close();
      process.exit(0);
    });
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
main().catch((error) => {
  console.error('Expressify startup failed. Check MongoDB and .env.', error.name, error.code);
  process.exit(1);
});
