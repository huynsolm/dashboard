import { hash, verify } from '@node-rs/argon2';

// @node-rs/argon2 기본 알고리즘은 argon2id
export function hashPassword(pw: string): Promise<string> {
  return hash(pw);
}

export async function verifyPassword(passwordHash: string, pw: string): Promise<boolean> {
  try {
    return await verify(passwordHash, pw);
  } catch {
    return false;
  }
}
