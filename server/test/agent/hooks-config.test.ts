import { test, expect, describe } from 'vitest';
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { agent, tempDir, SCRIPT } from './helpers.js';

const { hookCommand, isOurs, planInstall, applyInstall, planUninstall, applyUninstall, verifyUninstall } = agent;
const NOW = new Date('2026-12-17T03:04:05Z');
const SCRIPT_PATH = 'C:\\Users\\a\\AppData\\Local\\BinyAI\\aidash-report.cjs';

function setup(dirs: string[] = ['.claude']) {
  const home = tempDir('biny-home-');
  const app = tempDir('biny-app-');
  for (const d of dirs) mkdirSync(join(home, d), { recursive: true });
  return { home, app };
}
const install = (home: string, app: string, env: Record<string, string> = {}, script = SCRIPT_PATH) => {
  const plans = planInstall(home, env, script);
  applyInstall(plans, app, NOW);
  return plans;
};
const uninstall = (app: string) => {
  const plans = planUninstall(app);
  applyUninstall(plans);
  return plans;
};
const readJson = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const claudePath = (home: string) => join(home, '.claude', 'settings.json');
const byTool = (plans: any[], slug: string) => plans.find((p) => p.tool === slug);

describe('install (Claude Code and Codex shape)', () => {
  test('empty .claude gets one entry per event', () => {
    const { home, app } = setup();
    install(home, app);
    const s = readJson(claudePath(home));
    expect(Object.keys(s.hooks)).toEqual(['SessionStart', 'UserPromptSubmit', 'Notification', 'Stop', 'StopFailure', 'Interrupt', 'SessionEnd']);
    for (const [ev, groups] of Object.entries<any>(s.hooks)) {
      expect(groups).toHaveLength(1);
      expect(groups[0].hooks).toEqual([{ type: 'command', command: hookCommand(SCRIPT_PATH, 'claude-code', ev), timeout: 5 }]);
      expect(groups[0].hooks[0].command).toContain(`--biny-ai claude-code ${ev}`);
    }
    expect(s.hooks.Notification[0].matcher).toBe('permission_prompt');
    expect(s.hooks.Stop[0]).not.toHaveProperty('matcher');
  });

  test('existing hooks and keys stay in front', () => {
    const { home, app } = setup();
    const mine = { matcher: '', hooks: [{ type: 'command', command: 'echo mine' }] };
    writeFileSync(claudePath(home), JSON.stringify({ model: 'opus', hooks: { Stop: [mine] } }));
    install(home, app);
    const s = readJson(claudePath(home));
    expect(s.model).toBe('opus');
    expect(s.hooks.Stop[0]).toEqual(mine);
    expect(s.hooks.Stop).toHaveLength(2);
  });

  test('Codex config.toml [hooks] is noted', () => {
    const { home, app } = setup(['.codex']);
    writeFileSync(join(home, '.codex', 'config.toml'), 'model = "x"\n[hooks]\n');
    const plans = planInstall(home, {}, SCRIPT_PATH);
    expect(byTool(plans, 'codex').notes.join('\n')).toMatch(/config\.toml/);
    void app;
  });
});

test('install (Antigravity shape)', () => {
  const { home, app } = setup(['.gemini/antigravity']);
  const p = join(home, '.gemini', 'config', 'hooks.json');
  install(home, app);
  const s = readJson(p);
  const h = (ev: string) => [{ type: 'command', command: hookCommand(SCRIPT_PATH, 'antigravity', ev), timeout: 5 }];
  expect(s).toEqual({ 'biny-ai': { SessionStart: h('SessionStart'), PreInvocation: h('PreInvocation'), Stop: h('Stop') } });
  const other = { Stop: [{ type: 'command', command: 'echo other' }] };
  writeFileSync(p, JSON.stringify({ other, ...s }));
  install(home, app);
  expect(readJson(p).other).toEqual(other);
});

describe('reinstall', () => {
  test('second install is unchanged', () => {
    const { home, app } = setup();
    install(home, app);
    const before = readFileSync(claudePath(home), 'utf8');
    const plans = install(home, app);
    expect(byTool(plans, 'claude-code').status).toBe('unchanged');
    expect(readFileSync(claudePath(home), 'utf8')).toBe(before);
  });

  test('a new script path replaces only our commands', () => {
    const { home, app } = setup();
    install(home, app);
    install(home, app, {}, 'D:\\Biny\\aidash-report.cjs');
    const s = readJson(claudePath(home));
    for (const [ev, groups] of Object.entries<any>(s.hooks)) {
      expect(groups).toHaveLength(1);
      expect(groups[0].hooks[0].command).toBe(`node "D:/Biny/aidash-report.cjs" --biny-ai claude-code ${ev}`);
    }
  });

  test('the first install record is kept', () => {
    const { home, app } = setup();
    install(home, app);
    const first = readJson(join(app, 'install-state.json'));
    install(home, app);
    expect(readJson(join(app, 'install-state.json'))).toEqual(first);
    const rec = Object.values<any>(first.tools)[0];
    expect(rec).toMatchObject({ tool: 'claude-code', existed: false, backup: null });
  });
});

describe('uninstall', () => {
  test('restores the original deeply', () => {
    const { home, app } = setup();
    const original = { model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }], PreToolUse: [] } };
    writeFileSync(claudePath(home), '\uFEFF' + JSON.stringify(original));
    install(home, app);
    uninstall(app);
    expect(readJson(claudePath(home))).toEqual(original);
  });

  test('missing → install → reinstall → uninstall removes the file', () => {
    const { home, app } = setup();
    install(home, app);
    install(home, app);
    uninstall(app);
    expect(existsSync(claudePath(home))).toBe(false);
  });

  test('pre-existing empty hooks object is kept', () => {
    const { home, app } = setup();
    writeFileSync(claudePath(home), JSON.stringify({ hooks: {} }));
    install(home, app);
    uninstall(app);
    expect(readJson(claudePath(home))).toEqual({ hooks: {} });
  });

  test('hooks the user added after install stay', () => {
    const { home, app } = setup();
    install(home, app);
    const s = readJson(claudePath(home));
    s.hooks.Stop.push({ hooks: [{ type: 'command', command: 'echo later' }] });
    writeFileSync(claudePath(home), JSON.stringify(s));
    uninstall(app);
    expect(readJson(claudePath(home))).toEqual({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo later' }] }] } });
  });

  test('an entry the user modified is kept and noted', () => {
    const { home, app } = setup();
    install(home, app);
    const s = readJson(claudePath(home));
    s.hooks.Stop[0].hooks[0].command += ' && echo x';
    writeFileSync(claudePath(home), JSON.stringify(s));
    expect(isOurs(s.hooks.Stop[0].hooks[0].command, 'claude-code', 'Stop')).toBe('modified');
    const plans = uninstall(app);
    expect(byTool(plans, 'claude-code').notes.join('\n')).toMatch(/Stop/);
    expect(readJson(claudePath(home)).hooks.Stop[0].hooks[0].command).toContain('&& echo x');
  });

  test('uses the recorded path even if CODEX_HOME changes', () => {
    const { home, app } = setup();
    const cx = tempDir('biny-cx-');
    install(home, app, { CODEX_HOME: cx });
    expect(existsSync(join(cx, 'hooks.json'))).toBe(true);
    uninstall(app);
    expect(existsSync(join(cx, 'hooks.json'))).toBe(false);
  });

  test('verifyUninstall reports same/different and remaining entries', () => {
    const { home, app } = setup();
    writeFileSync(claudePath(home), JSON.stringify({ model: 'x' }));
    install(home, app);
    const partial = readJson(claudePath(home));
    expect(verifyUninstall(app)).toEqual([{ tool: 'claude-code', sameAsBackup: false, remaining: 7 }]);
    void partial;
    uninstall(app);
    expect(verifyUninstall(app)).toEqual([{ tool: 'claude-code', sameAsBackup: true, remaining: 0 }]);
  });
});

describe('BOM은 읽고, 깨진 JSON은 건드리지 않는다', () => {
  test('BOM is read and not written back', () => {
    const { home, app } = setup();
    writeFileSync(claudePath(home), '\uFEFF{"hooks":{}}');
    install(home, app);
    expect(readFileSync(claudePath(home), 'utf8').charCodeAt(0)).not.toBe(0xfeff);
  });

  for (const bad of ['{"hooks":', '{"hooks":[]}', '{"hooks":{"Stop":{}}}', '{"hooks":{"Stop":[{"hooks":"x"}]}}', '[]']) {
    test(`invalid ${bad} is skipped byte for byte`, () => {
      const { home, app } = setup();
      writeFileSync(claudePath(home), bad);
      const plans = install(home, app);
      expect(byTool(plans, 'claude-code').status).toBe('skip-invalid');
      expect(readFileSync(claudePath(home), 'utf8')).toBe(bad);
    });
  }
});

test('한글·공백 경로도 한 번만 들어간다', () => {
  const { home, app } = setup(['.codex']);
  const script = 'C:\\Users\\홍 길동\\AppData\\Local\\BinyAI\\aidash-report.cjs';
  expect(hookCommand(script, 'codex', 'Stop')).toBe('node "C:/Users/홍 길동/AppData/Local/BinyAI/aidash-report.cjs" --biny-ai codex Stop');
  expect(isOurs(hookCommand(script, 'codex', 'Stop'), 'codex', 'Stop')).toBe('exact');
  install(home, app, {}, script);
  install(home, app, {}, script);
  const s = readJson(join(home, '.codex', 'hooks.json'));
  for (const groups of Object.values<any>(s.hooks)) expect(groups).toHaveLength(1);
});

test('backup holds the original', () => {
  const { home, app } = setup();
  const orig = '{"model":"x"}';
  writeFileSync(claudePath(home), orig);
  install(home, app);
  const files = readdirSync(join(app, 'backup'));
  expect(files).toEqual(['claude-code-20261217-030405.json']);
  expect(readFileSync(join(app, 'backup', files[0]), 'utf8')).toBe(orig);
});

test('apply refuses a file changed after planning', () => {
  const { home, app } = setup();
  writeFileSync(claudePath(home), '{}');
  const plans = planInstall(home, {}, SCRIPT_PATH);
  writeFileSync(claudePath(home), '{"model":"changed"}');
  expect(() => applyInstall(plans, app, NOW)).toThrow();
  expect(readFileSync(claudePath(home), 'utf8')).toBe('{"model":"changed"}');
});

describe('command line', () => {
  // 개발자 PC의 CODEX_HOME·CLAUDE_CONFIG_DIR가 실제 설정을 가리키지 않게, 모두 임시 home 안으로 고정한다
  const cli = (args: string[], home: string, app: string) =>
    spawnSync(process.execPath, [SCRIPT, ...args], {
      env: { ...process.env, HOME: home, USERPROFILE: home, BINY_AI_DIR: app, CODEX_HOME: join(home, '.codex'), CLAUDE_CONFIG_DIR: join(home, '.claude') },
      encoding: 'utf8',
    });

  test('a CODEX_HOME or CLAUDE_CONFIG_DIR outside the test home is never touched', () => {
    const outside = tempDir('biny-real-');
    for (const d of ['codex', 'claude']) mkdirSync(join(outside, d));
    writeFileSync(join(outside, 'codex', 'hooks.json'), '{}');
    writeFileSync(join(outside, 'claude', 'settings.json'), '{}');
    const saved = { c: process.env.CODEX_HOME, l: process.env.CLAUDE_CONFIG_DIR };
    process.env.CODEX_HOME = join(outside, 'codex');
    process.env.CLAUDE_CONFIG_DIR = join(outside, 'claude');
    try {
      const { home, app } = setup(['.claude', '.codex']);
      cli(['--install-hooks', '--dry-run'], home, app);
      expect(cli(['--install-hooks'], home, app).status).toBe(0);
      expect(readFileSync(join(outside, 'codex', 'hooks.json'), 'utf8')).toBe('{}');
      expect(readFileSync(join(outside, 'claude', 'settings.json'), 'utf8')).toBe('{}');
      expect(existsSync(join(home, '.codex', 'hooks.json'))).toBe(true);
    } finally {
      if (saved.c === undefined) delete process.env.CODEX_HOME;
      else process.env.CODEX_HOME = saved.c;
      if (saved.l === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = saved.l;
    }
  });

  test('--verify-uninstall fails while BINY hooks remain, even without install-state', () => {
    const { home, app } = setup();
    cli(['--install-hooks', '--dry-run'], home, app);
    cli(['--install-hooks'], home, app);
    expect(cli(['--verify-uninstall'], home, app).status).toBe(1);
    const state = readFileSync(join(app, 'install-state.json'));
    writeFileSync(join(app, 'install-state.json'), '{"tools":{}}');
    expect(cli(['--verify-uninstall'], home, app).status).toBe(1);
    writeFileSync(join(app, 'install-state.json'), state);
    expect(cli(['--uninstall-hooks'], home, app).status).toBe(0);
    expect(cli(['--verify-uninstall'], home, app).status).toBe(0);
  });

  test('a broken install-state.json stops uninstall instead of finding nothing', () => {
    const { home, app } = setup();
    cli(['--install-hooks', '--dry-run'], home, app);
    cli(['--install-hooks'], home, app);
    writeFileSync(join(app, 'install-state.json'), '{"tools":');
    const before = readFileSync(claudePath(home), 'utf8');
    const r = cli(['--uninstall-hooks'], home, app);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('install-state.json');
    expect(readFileSync(claudePath(home), 'utf8')).toBe(before);
  });

  test('dry-run changes nothing and shows only commands', () => {
    const { home, app } = setup();
    writeFileSync(claudePath(home), JSON.stringify({ model: 'secret-model-name' }));
    const r = cli(['--install-hooks', '--dry-run'], home, app);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('Claude Code');
    expect(r.stdout).toContain('추가');
    expect(r.stdout).not.toContain('secret-model-name');
    expect(readJson(claudePath(home))).toEqual({ model: 'secret-model-name' });
  });

  test('dry-run --json lists each tool for the per-tool question, without config content', () => {
    const { home, app } = setup(['.claude', '.codex']);
    writeFileSync(claudePath(home), JSON.stringify({ model: 'secret-model-name' }));
    const r = cli(['--install-hooks', '--dry-run', '--json'], home, app);
    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain('secret-model-name');
    const list = JSON.parse(r.stdout) as { tool: string; name: string; status: string; changes: string[]; notes: string[] }[];
    expect(list.find((p) => p.tool === 'claude-code')).toMatchObject({ name: 'Claude Code', status: 'change' });
    expect(list.find((p) => p.tool === 'antigravity')).toMatchObject({ status: 'skip-missing' });
    expect(existsSync(join(app, 'pending-install.json'))).toBe(true);
  });

  test('a file changed after the dry-run is not written', () => {
    const { home, app } = setup();
    writeFileSync(claudePath(home), '{}');
    cli(['--install-hooks', '--dry-run'], home, app);
    writeFileSync(claudePath(home), '{"model":"new"}');
    const r = cli(['--install-hooks'], home, app);
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).toContain('다시 실행');
    expect(readJson(claudePath(home))).toEqual({ model: 'new' });
  });

  test('--only applies just the chosen tools', () => {
    const { home, app } = setup(['.claude', '.codex']);
    cli(['--install-hooks', '--dry-run'], home, app);
    const r = cli(['--install-hooks', '--only', 'codex'], home, app);
    expect(r.status).toBe(0);
    expect(existsSync(join(home, '.codex', 'hooks.json'))).toBe(true);
    expect(existsSync(claudePath(home))).toBe(false);
  });

  test('--verify-uninstall prints no config content', () => {
    const { home, app } = setup();
    writeFileSync(claudePath(home), JSON.stringify({ model: 'secret-model-name' }));
    cli(['--install-hooks', '--dry-run'], home, app);
    cli(['--install-hooks'], home, app);
    cli(['--uninstall-hooks'], home, app);
    const r = cli(['--verify-uninstall'], home, app);
    expect(r.stdout).toContain('Claude Code');
    expect(r.stdout).toContain('같음');
    expect(r.stdout).not.toContain('secret-model-name');
  });
});

describe('review fixes', () => {
  test('install keeps a user empty hook group, and uninstall leaves it too', () => {
    const { home, app } = setup();
    const empty = { matcher: 'x', hooks: [] };
    writeFileSync(claudePath(home), JSON.stringify({ hooks: { Stop: [empty] } }));
    install(home, app);
    expect(readJson(claudePath(home)).hooks.Stop[0]).toEqual(empty);
    uninstall(app);
    expect(readJson(claudePath(home))).toEqual({ hooks: { Stop: [empty] } });
  });

  test('a group shared with user hooks keeps its matcher; ours moves to its own group', () => {
    const { home, app } = setup();
    const user = { type: 'command', command: 'echo mine' };
    const ours = { type: 'command', command: hookCommand(SCRIPT_PATH, 'claude-code', 'Notification'), timeout: 5 };
    writeFileSync(claudePath(home), JSON.stringify({ hooks: { Notification: [{ matcher: 'idle_prompt', hooks: [user, ours] }] } }));
    const plans = install(home, app);
    const groups = readJson(claudePath(home)).hooks.Notification;
    expect(groups[0]).toEqual({ matcher: 'idle_prompt', hooks: [user] });
    expect(groups[1]).toEqual({ matcher: 'permission_prompt', hooks: [ours] });
    expect(byTool(plans, 'claude-code').changes).toContain('Notification 갱신');
  });

  test('a write failure part way keeps the record of tools already changed', () => {
    const { home, app } = setup(['.claude', '.codex']);
    const plans = planInstall(home, {}, SCRIPT_PATH);
    const failing = (file: string, text: string) => {
      if (file.includes('.codex')) throw new Error('disk full');
      writeFileSync(file, text);
    };
    expect(() => applyInstall(plans, app, NOW, failing)).toThrow('disk full');
    const tools = Object.values<any>(readJson(join(app, 'install-state.json')).tools).map((r) => r.tool);
    expect(tools).toContain('claude-code');
    uninstall(app);
    expect(existsSync(claudePath(home))).toBe(false);
  });

  test('Antigravity group with an enabled flag is valid and is removed when only the flag is left', () => {
    const { home, app } = setup(['.gemini/config']);
    const p = join(home, '.gemini', 'config', 'hooks.json');
    install(home, app);
    const cur = readJson(p);
    cur['biny-ai'].enabled = false;
    writeFileSync(p, JSON.stringify(cur));
    expect(byTool(planInstall(home, {}, SCRIPT_PATH), 'antigravity').status).toBe('unchanged');
    uninstall(app);
    expect(existsSync(p)).toBe(false);
  });
});
