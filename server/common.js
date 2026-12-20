class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
function text(value, max = 8000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new InputError('Please check the required fields and their length.');
  return value.trim();
}
function id(value) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new InputError('Invalid ID.');
  return n;
}
function account(body) {
  const username = text(body.username, 50),
    email = text(body.email, 100);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new InputError('Enter a valid email address.');
  return { username, email };
}
function password(value) {
  if (
    typeof value !== 'string' ||
    value.length < 9 ||
    !/[A-Z]/.test(value) ||
    !/[a-z]/.test(value) ||
    !/[0-9]/.test(value) ||
    !/[\W_]/.test(value) ||
    Buffer.byteLength(value) > 72
  )
    throw new InputError(
      'Use at least 9 characters with uppercase, lowercase, a number and a special character (maximum 72 bytes).',
    );
  return value;
}
const avatar = (value) =>
  !value || value.endsWith('assets/logo.png')
    ? '/assets/avatar.svg'
    : value.includes('api.dicebear.com/')
      ? '/assets/mark.svg'
      : '/' + value.replace(/^\/+/, '');
function formatDate(date, format) {
  return new Date(date).toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    ...(format.includes('yyyy') ? { year: 'numeric' } : {}),
    ...(format.includes('HH') ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
  });
}
module.exports = { InputError, text, id, account, password, avatar, formatDate };
