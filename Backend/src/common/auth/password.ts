import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const dummySalt = Buffer.alloc(16);
const dummyKey = Buffer.alloc(64);

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return `scrypt:${salt.toString('hex')}:${key.toString('hex')}`;
}

export async function verifyPassword(
  password: string,
  passwordHash?: string,
): Promise<boolean> {
  const stored = /^scrypt:([a-f0-9]{32}):([a-f0-9]{128})$/.exec(
    passwordHash ?? '',
  );
  const salt = stored ? Buffer.from(stored[1], 'hex') : dummySalt;
  const expected = stored ? Buffer.from(stored[2], 'hex') : dummyKey;
  const actual = await deriveKey(password, salt);
  return timingSafeEqual(actual, expected) && stored !== null;
}
