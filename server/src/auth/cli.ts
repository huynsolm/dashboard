// 서버 관리자 명령: 비밀번호 설정, 2단계 인증 (재)설정, 업데이트 전 백업
//   npm -w server run admin -- set-password
//   npm -w server run admin -- setup-totp
//   npm -w server run admin -- backup-now   (backups/before-update-*.db, 자동으로 지우지 않음)
// 컨테이너 안에서는: docker compose exec app node dist/auth/cli.js set-password
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import qrcode from 'qrcode-terminal';
import { loadConfig } from '../config.js';
import { openDb } from '../db/db.js';
import { migrate } from '../db/migrate.js';
import { sqliteBackup } from '../backup/sqliteBackup.js';
import { hashPassword } from './password.js';
import { setupTotp } from './totp.js';

// 입력 줄을 하나의 readline에서 차례로 받는다(파이프 입력도 동작). 터미널이면 입력을 화면에 보이지 않는다.
function makePrompter() {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY === true });
  const lines: string[] = [];
  const waiting: ((s: string | null) => void)[] = [];
  let closed = false;
  rl.on('line', (l) => (waiting.length ? waiting.shift()!(l) : lines.push(l)));
  rl.on('close', () => {
    closed = true;
    while (waiting.length) waiting.shift()!(null);
  });
  const out = rl as unknown as { _writeToOutput: (s: string) => void };
  const write = out._writeToOutput.bind(rl);
  let muted = false;
  out._writeToOutput = (s: string) => {
    if (!muted || s === '\r\n' || s === '\n') write(s);
  };
  return {
    async ask(question: string): Promise<string> {
      process.stdout.write(question);
      muted = true;
      const line = lines.length ? lines.shift()! : closed ? null : await new Promise<string | null>((r) => waiting.push(r));
      muted = false;
      if (!process.stdin.isTTY) process.stdout.write('\n');
      if (line === null) throw new Error('입력이 끝났습니다.');
      return line;
    },
    close: () => rl.close(),
  };
}

async function main() {
  const cmd = process.argv[2];
  process.umask(0o077); // 이 명령이 만드는 파일도 주인만 읽게
  const config = loadConfig(process.env);
  const db = openDb(join(config.dataDir, 'biny.db'));
  migrate(db);

  if (cmd === 'set-password') {
    const prompt = makePrompter();
    const pw = await prompt.ask('새 비밀번호(12자 이상): ');
    if (pw.length < 12) throw new Error('비밀번호는 12자 이상이어야 합니다.');
    const again = await prompt.ask('한 번 더 입력: ');
    prompt.close();
    if (pw !== again) throw new Error('두 입력이 다릅니다.');
    const h = await hashPassword(pw);
    db.prepare('insert into users(id, password_hash) values(1, ?) on conflict(id) do update set password_hash = excluded.password_hash').run(h);
    db.prepare('delete from login_sessions').run();
    console.log('비밀번호를 저장했습니다. 모든 로그인 세션을 끝냈습니다.');
    return;
  }

  if (cmd === 'setup-totp') {
    const { otpauthUrl, secret, recoveryCodes } = setupTotp(db);
    db.prepare('delete from login_sessions').run();
    console.log('인증 앱(Google Authenticator 등)으로 아래 QR을 찍으세요.\n');
    qrcode.generate(otpauthUrl, { small: true });
    console.log(`\nQR을 못 찍으면 직접 입력: ${secret}\n`);
    console.log('복구 코드 (각 1회용, 안전한 곳에 보관하세요):');
    for (const c of recoveryCodes) console.log(`  ${c}`);
    console.log('\n이전 2단계 인증과 복구 코드는 더 이상 쓸 수 없습니다. 모든 로그인 세션을 끝냈습니다.');
    return;
  }

  if (cmd === 'backup-now') {
    const file = await sqliteBackup(db, config.backupDir, new Date(), 14, 'before-update');
    console.log(`백업했습니다: ${file}`);
    return;
  }

  console.log('사용법: admin -- set-password | setup-totp | backup-now');
  process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
