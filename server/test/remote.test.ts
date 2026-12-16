import { test, expect } from 'vitest';
import { normalizeRemote } from '../src/projects/remote.js';

test.each([
  ['git@github.com:Huynsolm/Dashboard.git', 'github.com/huynsolm/dashboard'],
  ['https://github.com/huynsolm/dashboard', 'github.com/huynsolm/dashboard'],
  ['https://github.com/huynsolm/dashboard.git/', 'github.com/huynsolm/dashboard'],
  ['ssh://git@github.com/huynsolm/dashboard.git', 'github.com/huynsolm/dashboard'],
  ['ssh://git@github.com:22/huynsolm/dashboard.git', 'github.com/huynsolm/dashboard'],
  ['https://ghp_secret@github.com/huynsolm/dashboard', 'github.com/huynsolm/dashboard'],
  ['https://user:pw@gitlab.com/a/b', 'gitlab.com/a/b'],
  ['  github.com/huynsolm/dashboard  ', 'github.com/huynsolm/dashboard'],
  ['https://gitlab.com/group/sub/repo.git', 'gitlab.com/group/sub/repo'],
  ['not a url', null],
  ['https://github.com/onlyowner', null],
  ['', null],
])('normalizeRemote(%s)', (input, out) => expect(normalizeRemote(input)).toBe(out));
