const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const multer = require('multer');
const { InputError } = require('./common');
const parse = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 10, fieldSize: 32768 },
});
function mediaType(data, video) {
  const header = data.toString('latin1', 0, 12);
  if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return ['png', 'image/png'];
  if (data[0] === 255 && data[1] === 216 && data[2] === 255) return ['jpg', 'image/jpeg'];
  if (/^GIF8[79]a/.test(header)) return ['gif', 'image/gif'];
  if (header.startsWith('RIFF') && header.endsWith('WEBP')) return ['webp', 'image/webp'];
  if (video && header.slice(4, 8) === 'ftyp')
    return header.endsWith('qt  ') ? ['mov', 'video/quicktime'] : ['mp4', 'video/mp4'];
  throw new InputError(
    'Choose a JPEG, PNG, GIF or WebP image' + (video ? ' or an MP4 or MOV video.' : '.'),
  );
}
async function withUpload(root, folder, file, save) {
  if (!file) return save(null);
  const [ext, fileType] = mediaType(file.buffer, folder === 'posts');
  const name = randomUUID() + '.' + ext;
  const dest = path.join(root, folder, name);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, file.buffer, { flag: 'wx' });
  try {
    return await save({
      fileName: file.originalname,
      fileType,
      filePath: '/uploads/' + folder + '/' + name,
      fileSize: file.size,
    });
  } catch (err) {
    await fs.unlink(dest).catch(() => {});
    throw err;
  }
}
module.exports = { parse, withUpload };
