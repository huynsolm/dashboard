'use strict';
// -SelfTest용 축소판 가짜 CLI. 실제 AI를 부르지 않는다. 첫 인자는 종류(codex|gemini)이다.
const fs = require('fs');

const HELP = {
  codex: '--ask-for-approval <never>\n',
  'codex-exec': '--sandbox <read-only>\n--cd\n--output-last-message\n--skip-git-repo-check\n--ephemeral\n--ignore-user-config\n',
  gemini: '--approval-mode <plan>\n--output-format <json>\n',
};

function main() {
  const [kind, ...args] = process.argv.slice(2);
  if (args.includes('--help')) { process.stdout.write(HELP[kind === 'codex' && args[0] === 'exec' ? 'codex-exec' : kind] || ''); return; }
  if (args.includes('--version')) { process.stdout.write(`selftest-${kind} 1.0.0\n`); return; }
  if (args[0] === 'login' && args[1] === 'status') { process.stdout.write('Logged in using ChatGPT\n'); return; }
  const chunks = [];
  process.stdin.on('data', (d) => chunks.push(d));
  process.stdin.on('end', () => {
    const extra = process.env.SELFTEST_MODE === 'leak' ? '서버 10.20.30.40\n' : '';
    const text = `# 자체 시험 ${kind}\n\n- 판정: 통과\n${extra}`;
    if (kind === 'codex') {
      const i = args.indexOf('--output-last-message');
      fs.writeFileSync(args[i + 1], text);
    } else {
      process.stdout.write(JSON.stringify({ response: text, stats: { models: { selftest: {} } } }));
    }
  });
}

main();
