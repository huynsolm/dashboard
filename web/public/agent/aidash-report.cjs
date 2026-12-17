#!/usr/bin/env node
'use strict';
// BINY AI Command Center 보고 프로그램 (Windows hook용, 의존성 없음, Node 18+)
// 설계: docs/superpowers/specs/2026-12-17-stage2-windows-collector-design.md
const fs = require('fs');

// 경로는 / 로 잇는다(Windows에서도 동작하고 hook 명령과 같은 모양).
function joinPath(...parts) {
  return parts
    .map((p, i) => {
      let s = String(p).replace(/\\/g, '/');
      if (i > 0) s = s.replace(/^\/+/, '');
      return i < parts.length - 1 ? s.replace(/\/+$/, '') : s;
    })
    .join('/');
}
const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

const ev = (name, extra) => ({ name, timeout: 5, ...extra });

const TOOLS = [
  {
    slug: 'claude-code',
    name: 'Claude Code',
    shape: 'claude',
    configDir: (home, env) => env.CLAUDE_CONFIG_DIR || joinPath(home, '.claude'),
    configPath(home, env) {
      return joinPath(this.configDir(home, env), 'settings.json');
    },
    detect(home, env) {
      return isDir(this.configDir(home, env));
    },
    events: [
      ev('SessionStart'),
      ev('UserPromptSubmit'),
      ev('Notification', { matcher: 'permission_prompt' }),
      ev('Stop'),
      ev('StopFailure'),
      ev('Interrupt'),
      ev('SessionEnd'),
    ],
  },
  {
    slug: 'codex',
    name: 'Codex',
    shape: 'codex',
    configDir: (home, env) => env.CODEX_HOME || joinPath(home, '.codex'),
    configPath(home, env) {
      return joinPath(this.configDir(home, env), 'hooks.json');
    },
    detect(home, env) {
      return isDir(this.configDir(home, env));
    },
    events: [ev('SessionStart'), ev('UserPromptSubmit'), ev('PermissionRequest'), ev('Stop'), ev('SessionEnd', { timeout: 3 })],
  },
  {
    slug: 'antigravity',
    name: 'Antigravity',
    shape: 'antigravity',
    configPath: (home) => joinPath(home, '.gemini', 'config', 'hooks.json'),
    // ~/.gemini/config 는 hook을 처음 넣기 전에는 없을 수 있다
    detect: (home) => ['antigravity', 'antigravity-cli', 'antigravity-ide', 'config'].some((d) => isDir(joinPath(home, '.gemini', d))),
    events: [ev('SessionStart'), ev('PreInvocation'), ev('Stop')],
  },
];

async function main(argv) {
  void argv;
}

module.exports = { TOOLS, joinPath, main };
if (require.main === module) main(process.argv);
