'use strict';
// 시험용 가짜 Codex/Gemini CLI. FAKE_MODE 환경변수로 동작을 바꾼다.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const HELP = {
  codex: '--ask-for-approval <never|on-request|untrusted>\n  -h, --help\n',
  'codex-exec': '--sandbox <read-only|workspace-write>\n--cd <DIR>\n--output-last-message <FILE>\n--skip-git-repo-check\n--ephemeral\n--ignore-user-config\n',
  gemini: '--approval-mode <default|plan|yolo>\n--output-format <text|json>\n-p, --prompt\n',
};

function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.on('data', (d) => chunks.push(d));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks)));
    process.stdin.on('error', () => resolve(Buffer.concat(chunks)));
  });
}

function phaseOf(kind, args) {
  if (args.includes('--help')) return kind === 'codex' && args[0] === 'exec' ? 'exec-help' : 'help';
  if (args.includes('--version')) return 'version';
  if (args[0] === 'login' && args[1] === 'status') return 'login-status';
  return 'review';
}

let STDIN_TEXT = '';
function answer(kind, extra = '') {
  // -Check 시험 실행은 "판정: OK 라고만 답하세요"를 보낸다.
  const verdict = /판정: OK 라고만/.test(STDIN_TEXT) ? 'OK' : (process.env.FAKE_VERDICT || '그대로');
  return `# fake ${kind}\n\n- 판정: ${verdict}\n${extra}`;
}

function emit(kind, args, text) {
  if (kind === 'codex') {
    const i = args.indexOf('--output-last-message');
    if (i >= 0 && text !== null) fs.writeFileSync(args[i + 1], text);
  } else {
    process.stdout.write(JSON.stringify({ response: text, stats: { models: { 'fake-model': {} } } }));
  }
}

const sleepForever = () => setInterval(() => {}, 1e9);

async function main(kind) {
  const args = process.argv.slice(2);
  const env = process.env;
  const phase = phaseOf(kind, args);
  if (env.FAKE_LOG) fs.appendFileSync(env.FAKE_LOG, `${kind} ${phase}\n`);
  if ((phase === 'help' || phase === 'exec-help') && kind === 'codex' && env.FAKE_NO_PLATFORM_HELP === '1') { process.stderr.write('Missing optional dependency @openai/codex-win32-x64\n'); return 1; }
  if (phase === 'help') { process.stdout.write(env.FAKE_HELP || HELP[kind]); return 0; }
  if (phase === 'exec-help') { process.stdout.write(env.FAKE_HELP_EXEC || HELP['codex-exec']); return 0; }
  if (phase === 'version') {
    if (kind === 'codex' && env.FAKE_NO_PLATFORM === '1') { process.stderr.write('Missing optional dependency @openai/codex-win32-x64\n'); return 1; }
    process.stdout.write(`fake-${kind} 0.0.0\n`);
    return 0;
  }
  if (phase === 'login-status') {
    process.stdout.write(`${env.FAKE_LOGIN ?? 'Logged in using ChatGPT'}\n`);
    return Number(env.FAKE_LOGIN_CODE ?? 0);
  }
  const mode = env.FAKE_MODE || 'ok';
  if (mode === 'ok') STDIN_TEXT = (await readStdin()).toString('utf8');
  const ready = () => { if (env.FAKE_READY) fs.writeFileSync(env.FAKE_READY, String(process.pid)); };
  switch (mode) {
    case 'ok': emit(kind, args, answer(kind)); return 0;
    case 'leak': emit(kind, args, answer(kind, '서버 10.20.30.40\n')); return 0;
    case 'empty': emit(kind, args, '   \n'); return 0;
    case 'badjson': if (kind === 'gemini') process.stdout.write('{bad'); else emit(kind, args, answer(kind)); return 0;
    case 'notice':
      if (kind === 'gemini') { process.stdout.write('Loaded cached credentials.\n'); emit(kind, args, answer(kind)); } else emit(kind, args, answer(kind));
      return 0;
    case 'fail': process.stderr.write('fake failure\n'); return 1;
    case 'hang': ready(); sleepForever(); return null;
    case 'child-hang': {
      const c = spawn(process.execPath, ['-e', 'setInterval(()=>{},1e9)'], { stdio: 'inherit' });
      fs.writeFileSync(env.FAKE_PIDFILE, String(c.pid));
      ready(); sleepForever(); return null;
    }
    case 'parent-exit': {
      const c = spawn(process.execPath, ['-e', 'setInterval(()=>{},1e9)'], { detached: true, stdio: 'ignore' });
      c.unref();
      fs.writeFileSync(env.FAKE_PIDFILE, String(c.pid));
      emit(kind, args, answer(kind));
      return 0;
    }
    case 'wait-stdin': await readStdin(); emit(kind, args, answer(kind)); return 0;
    case 'echo-stdin-hash': {
      const bytes = await readStdin();
      emit(kind, args, answer(kind, `stdin-sha256: ${crypto.createHash('sha256').update(bytes).digest('hex')}\n`));
      return 0;
    }
    case 'barrier': {
      const dir = env.FAKE_BARRIER;
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, kind), '');
      const end = Date.now() + 10e3;
      while (Date.now() < end) {
        if (fs.existsSync(path.join(dir, 'codex')) && fs.existsSync(path.join(dir, 'gemini'))) { emit(kind, args, answer(kind)); return 0; }
        await new Promise((r) => setTimeout(r, 50));
      }
      return 3;
    }
    default: process.stderr.write(`unknown FAKE_MODE ${mode}\n`); return 2;
  }
}

module.exports = {
  main(kind) {
    main(kind).then((code) => { if (code !== null) process.exitCode = code; }, () => { process.exitCode = 9; });
  },
};
