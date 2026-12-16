import { randomInt, timingSafeEqual } from 'node:crypto';
import { generateSecret, generateURI, verify } from 'otplib';
import type { Database } from 'better-sqlite3';
import { sha256hex } from '../crypto.js';

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 헷갈리는 I, O, 0, 1 제외

function recoveryCode(): string {
  let s = '';
  for (let i = 0; i < 10; i++) s += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
  return s;
}

export function setupTotp(db: Database): { otpauthUrl: string; secret: string; recoveryCodes: string[] } {
  const secret = generateSecret();
  const recoveryCodes = Array.from({ length: 8 }, recoveryCode);
  const info = db
    .prepare('update users set totp_secret = ?, recovery_hashes = ? where id = 1')
    .run(secret, JSON.stringify(recoveryCodes.map(sha256hex)));
  if (info.changes !== 1) throw new Error('사용자가 없습니다. 먼저 set-password를 실행하세요.');
  const otpauthUrl = generateURI({ issuer: 'BINY AI', label: 'biny', secret });
  return { otpauthUrl, secret, recoveryCodes };
}

// 6자리면 TOTP, 아니면 1회용 복구 코드
export async function checkSecondFactor(db: Database, code: string, now: Date): Promise<boolean> {
  const row = db.prepare('select totp_secret, recovery_hashes from users where id = 1').get() as
    | { totp_secret: string | null; recovery_hashes: string }
    | undefined;
  if (!row?.totp_secret) return false;
  const c = code.trim().toUpperCase().replace(/[\s-]/g, '');
  if (/^\d{6}$/.test(c)) {
    const res = await verify({ secret: row.totp_secret, token: c, epoch: Math.floor(now.getTime() / 1000), epochTolerance: 30 });
    return res.valid;
  }
  if (c.length !== 10) return false;
  const hashes = JSON.parse(row.recovery_hashes) as string[];
  const h = Buffer.from(sha256hex(c));
  const idx = hashes.findIndex((x) => x.length === h.length && timingSafeEqual(Buffer.from(x), h));
  if (idx < 0) return false;
  hashes.splice(idx, 1);
  db.prepare('update users set recovery_hashes = ? where id = 1').run(JSON.stringify(hashes));
  return true;
}
