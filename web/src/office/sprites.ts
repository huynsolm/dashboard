import type { Pose } from './model';

// 직접 그린 16×16 픽셀 격자(문자 하나 = 픽셀 하나)를 SVG 스프라이트 시트로 만든다.
// 프레임은 가로로 이어 붙이고, 화면에서는 CSS steps()로 넘긴다. 외부 그림은 쓰지 않는다.
export const SPRITE_SIZE = 32; // 화면 기본 크기(px). 격자 16칸을 2배로 그린다.
const GRID = 16;

type Grid = string[][];
type Palette = Record<string, string>;

const BASE = [
  '................',
  '......hhhh......',
  '....hhhhhhhh....',
  '....hhsssshh....',
  '....hssssssh....',
  '....sesssses....',
  '....ssssssss....',
  '.....ssmmss.....',
  '......ssss......',
  '....cccccccc....',
  '...cccccccccc...',
  '..scccccccccs...',
  '..scccccccccs...',
  '...cccccccccc...',
  '................',
  '................',
];

const CHAIR = [
  '................',
  '................',
  '................',
  '................',
  '................',
  '.....pppppp.....',
  '....pppppppp....',
  '....pqqqqqqp....',
  '....pqqqqqqp....',
  '....pqqqqqqp....',
  '....pqqqqqqp....',
  '....pppppppp....',
  '.......pp.......',
  '.......pp.......',
  '................',
  '................',
];

type Look = { hair: string; shirt: string; skin: string; acc: string; item: 'headset' | 'glasses' | 'cap' | 'bow' | 'beanie' | 'antenna' | 'goggles' | 'crown' | 'none' };

// 도구마다 머리·옷 색·소품이 다르다. 실존 캐릭터를 본뜨지 않은 단순한 사무실 직원이다.
const LOOKS: Record<string, Look> = {
  'claude-code': { hair: '#6b3f24', shirt: '#d9774f', skin: '#f2c9a0', acc: '#2b2b2b', item: 'headset' },
  codex: { hair: '#1f2328', shirt: '#3b7be8', skin: '#e9bd94', acc: '#d8dee6', item: 'glasses' },
  antigravity: { hair: '#c99a2e', shirt: '#8a5cf0', skin: '#f4d1ad', acc: '#2f2f6b', item: 'cap' },
  gemini: { hair: '#24346e', shirt: '#17a99a', skin: '#efc49c', acc: '#f06292', item: 'bow' },
  chatgpt: { hair: '#4a5160', shirt: '#14a774', skin: '#d9a77c', acc: '#f2b134', item: 'beanie' },
  hermes: { hair: '#a3a9b3', shirt: '#e8962a', skin: '#f0c7a2', acc: '#ff5252', item: 'antenna' },
  openclaw: { hair: '#a8322d', shirt: '#d8453c', skin: '#e7b892', acc: '#5ad1e6', item: 'goggles' },
  biny: { hair: '#2a2320', shirt: '#2c3e57', skin: '#f2cba6', acc: '#f5c542', item: 'crown' },
};

function hashHue(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

function lookOf(slug: string): Look {
  const known = LOOKS[slug];
  if (known) return known;
  const hue = hashHue(slug);
  return { hair: `hsl(${hue} 30% 25%)`, shirt: `hsl(${hue} 65% 52%)`, skin: '#efc49c', acc: `hsl(${(hue + 180) % 360} 60% 60%)`, item: 'none' };
}

const toGrid = (rows: string[]): Grid => rows.map((r) => r.split(''));
const clone = (g: Grid): Grid => g.map((r) => [...r]);
function put(g: Grid, pts: [number, number][], ch: string): Grid {
  for (const [x, y] of pts) if (y >= 0 && y < GRID && x >= 0 && x < GRID) g[y][x] = ch;
  return g;
}
function shiftDown(g: Grid, by = 1): Grid {
  const empty = () => Array(GRID).fill('.');
  return [...Array.from({ length: by }, empty), ...g.slice(0, GRID - by)];
}

function withItem(g: Grid, item: Look['item']): Grid {
  switch (item) {
    case 'headset':
      return put(g, [[3, 4], [3, 5], [12, 4], [12, 5], [4, 1], [5, 1], [10, 1], [11, 1], [4, 7], [5, 7]], 'a');
    case 'glasses':
      return put(g, [[4, 5], [6, 5], [7, 5], [8, 5], [9, 5], [11, 5]], 'a');
    case 'cap':
      return put(g, [[5, 1], [6, 1], [7, 1], [8, 1], [9, 1], [10, 1], [4, 2], [5, 2], [6, 2], [7, 2], [8, 2], [9, 2], [10, 2], [11, 2], [11, 3], [12, 3], [13, 3]], 'a');
    case 'bow':
      return put(g, [[10, 0], [12, 0], [10, 1], [11, 1], [12, 1]], 'a');
    case 'beanie':
      return put(g, [[7, 0], [8, 0], [5, 1], [6, 1], [7, 1], [8, 1], [9, 1], [10, 1], [4, 2], [5, 2], [6, 2], [7, 2], [8, 2], [9, 2], [10, 2], [11, 2]], 'a');
    case 'antenna':
      return put(g, [[8, 0], [8, 1]], 'a');
    case 'goggles':
      return put(g, [[4, 4], [5, 4], [6, 4], [7, 4], [8, 4], [9, 4], [10, 4], [11, 4]], 'a');
    case 'crown':
      return put(g, [[5, 0], [7, 0], [8, 0], [10, 0], [5, 1], [6, 1], [7, 1], [8, 1], [9, 1], [10, 1]], 'a');
    default:
      return g;
  }
}

const EYES_CLOSED: [number, number][] = [[5, 5], [10, 5]];

// 포즈마다 2~4프레임. 기본 몸에서 팔·눈·머리 위 표시만 바꾼다.
function poseFrames(pose: Pose, base: Grid): Grid[] {
  const b = () => clone(base);
  switch (pose) {
    case 'type': {
      // 두 손이 번갈아 자판 위로
      const a = put(put(b(), [[2, 11], [2, 12], [13, 11], [13, 12]], 'c'), [[3, 13], [11, 13]], 's');
      const c = put(put(b(), [[2, 11], [2, 12], [13, 11], [13, 12]], 'c'), [[4, 13], [12, 13]], 's');
      return [a, c];
    }
    case 'raise': {
      const arm = (top: number) => {
        const g = put(b(), [[13, 11], [13, 12]], 'c');
        for (let y = top + 1; y <= 10; y++) put(g, [[13, y]], 'c');
        return put(put(g, [[13, top]], 's'), [[14, 1], [14, 2], [14, 4]], 'y');
      };
      return [arm(3), arm(2)];
    }
    case 'look': {
      // 고개를 돌려 대표실 쪽을 보고, 말풍선 "?"
      const g = put(put(b(), [[5, 5], [10, 5]], 's'), [[4, 5], [8, 5]], 'e');
      const q = put(clone(g), [[13, 0], [14, 0], [14, 1], [13, 2], [13, 4]], 'w');
      return [g, q];
    }
    case 'alert': {
      const g = put(b(), [[5, 5], [10, 5]], 'w');
      const bolt = put(clone(g), [[13, 0], [12, 1], [13, 1], [12, 2], [11, 3]], 'y');
      return [bolt, g];
    }
    case 'doze': {
      const g = put(b(), EYES_CLOSED, 'k');
      const down = put(shiftDown(clone(g)), [[13, 1], [14, 1], [14, 2], [13, 3], [13, 5]], 'w');
      return [g, down];
    }
    case 'done': {
      const g = put(b(), [[6, 7], [9, 7]], 'm');
      const check = put(clone(g), [[12, 2], [13, 3], [14, 2], [15, 1]], 'g');
      return [check, check, g];
    }
    case 'sleep': {
      const g = shiftDown(put(b(), EYES_CLOSED, 'k'));
      const z1 = put(clone(g), [[12, 1], [13, 1], [13, 2], [12, 3], [13, 3]], 'w');
      const z2 = put(clone(g), [[13, 0], [14, 0], [14, 1], [13, 2], [14, 2]], 'w');
      return [z1, z2];
    }
    case 'empty':
      return [toGrid(CHAIR)];
  }
}

function svgSheet(frames: Grid[], pal: Palette): string {
  const w = frames.length * GRID;
  let rects = '';
  frames.forEach((g, f) => {
    g.forEach((row, y) => {
      let x = 0;
      while (x < GRID) {
        const ch = row[x];
        let end = x + 1;
        while (end < GRID && row[end] === ch) end++;
        const fill = pal[ch];
        if (ch !== '.' && fill) rects += `<rect x="${f * GRID + x}" y="${y}" width="${end - x}" height="1" fill="${fill}"/>`;
        x = end;
      }
    });
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${GRID * 2}" viewBox="0 0 ${w} ${GRID}" shape-rendering="crispEdges">${rects}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const cache = new Map<string, { url: string; frames: number }>();
function memo(key: string, make: () => { url: string; frames: number }) {
  let v = cache.get(key);
  if (!v) cache.set(key, (v = make()));
  return v;
}

export function characterSheet(slug: string, pose: Pose): { url: string; frames: number } {
  return memo(`c:${slug}:${pose}`, () => {
    const look = lookOf(slug);
    const base = withItem(toGrid(BASE), look.item);
    const frames = poseFrames(pose, base);
    const pal: Palette = {
      h: look.hair,
      s: look.skin,
      c: look.shirt,
      a: look.acc,
      e: '#1b1b1f',
      m: '#a0453a',
      k: '#3a2a24',
      w: '#ffffff',
      y: '#ffd23f',
      g: '#4ade80',
      p: '#59616e',
      q: '#3c434e',
    };
    return { url: svgSheet(frames, pal), frames: frames.length };
  });
}

const FURNITURE: Record<string, string[][]> = {
  desk: [
    [
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      'tttttttttttttttt',
      'dddddddddddddddd',
      '.d............d.',
      '.d............d.',
      '.d............d.',
      '.d............d.',
    ],
  ],
  monitor: [
    [
      '................',
      '................',
      '................',
      '................',
      '................',
      '..ffffffffffff..',
      '..fbbbbbbbbbbf..',
      '..fbbbbbbbbbbf..',
      '..fbbbbbbbbbbf..',
      '..fbbbbbbbbbbf..',
      '..ffffffffffff..',
      '.......ff.......',
      '.....ffffff.....',
      '................',
      '................',
      '................',
    ],
  ],
  plant: [
    [
      '................',
      '.......l........',
      '.....l.ll.l.....',
      '....llllllll....',
      '...lllLlllLll...',
      '....lLlllllL....',
      '.....llllll.....',
      '......llll......',
      '.......n........',
      '.....oooooo.....',
      '.....oooooo.....',
      '......oooo......',
      '......oooo......',
      '................',
      '................',
      '................',
    ],
  ],
  coffee: [
    [
      '................',
      '................',
      '...rrrrrrrrrr...',
      '...rffffffffr...',
      '...rfbbbbbbfr...',
      '...rffffffffr...',
      '...rrrr..rrrr...',
      '...rrr....rrr...',
      '...rrr.uu.rrr...',
      '...rrr.uu.rrr...',
      '...rrrrrrrrrr...',
      '...rrrrrrrrrr...',
      '................',
      '................',
      '................',
      '................',
    ],
  ],
  shelf: [
    [
      'dddddddddddddddd',
      'd.x.z.xx.z.x.x.d',
      'd.x.z.xx.z.x.x.d',
      'dddddddddddddddd',
      'd.zz.x.x.zz.x..d',
      'd.zz.x.x.zz.x..d',
      'dddddddddddddddd',
      'd.x.xx.z.x.zz.xd',
      'd.x.xx.z.x.zz.xd',
      'dddddddddddddddd',
      'd..............d',
      'd..............d',
      'dddddddddddddddd',
      '................',
      '................',
      '................',
    ],
  ],
  window: [
    [
      'ffffffffffffffff',
      'fvvvvvvfvvvvvvvf',
      'fvvvvvvfvvvvvvvf',
      'fvvvvvvfvvvvvvvf',
      'fvvvvvvfvvvvvvvf',
      'fvvvvvvfvvvvvvvf',
      'ffffffffffffffff',
      'fvvvvvvfvvvvvvvf',
      'fvvvvvvfvvvvvvvf',
      'fvvvvvvfvvvvvvvf',
      'fvvvvvvfvvvvvvvf',
      'fvvvvvvfvvvvvvvf',
      'ffffffffffffffff',
      '................',
      '................',
      '................',
    ],
  ],
};

// on: 모니터는 켜짐(불빛 2프레임), 창문은 밤, 커피머신은 김.
export function furnitureSheet(item: 'desk' | 'monitor' | 'plant' | 'coffee' | 'shelf' | 'window', on = false): { url: string; frames: number } {
  return memo(`f:${item}:${on}`, () => {
    let frames = FURNITURE[item].map(toGrid);
    if (item === 'monitor' && on) {
      const lit = put(clone(frames[0]), [[4, 7], [5, 7], [6, 7], [4, 8], [5, 8], [7, 8], [8, 8]], 'B');
      frames = [frames[0], lit];
    }
    if (item === 'window') {
      // 밤: 달과 별, 낮: 해와 구름
      const g = clone(frames[0]);
      if (on) {
        put(g, [[2, 2], [5, 4], [10, 2], [13, 9], [3, 9], [11, 4]], 'S');
        put(g, [[12, 1], [13, 1], [12, 2], [13, 3], [14, 3], [12, 3]], 'M');
      } else {
        put(g, [[2, 1], [3, 1], [2, 2], [3, 2]], 'Y');
        put(g, [[9, 3], [10, 3], [11, 3], [8, 4], [9, 4], [10, 4], [11, 4], [12, 4], [3, 9], [4, 9], [2, 10], [3, 10], [4, 10], [5, 10]], 'C');
      }
      frames = [g];
    }
    if (item === 'plant') {
      const sway = put(clone(frames[0]), [[7, 1], [5, 2], [10, 2]], '.');
      put(sway, [[8, 1], [6, 2], [11, 2]], 'l');
      frames = [frames[0], frames[0], sway];
    }
    if (item === 'coffee' && on) {
      const steam = put(clone(frames[0]), [[7, 0], [8, 1]], 'w');
      frames = [frames[0], steam];
    }
    const pal: Palette = {
      t: '#8a5a3c',
      d: '#5e3d29',
      f: '#2a2f38',
      b: item === 'monitor' && on ? '#3b82f6' : '#1a1e26',
      B: '#bfe3ff',
      l: '#3f9b55',
      L: '#6cc47f',
      n: '#5e3d29',
      o: '#b5643c',
      r: '#6b7280',
      u: '#2b2b2b',
      w: '#e5e7eb',
      x: '#c0504d',
      z: '#4f81bd',
      v: on ? '#16213f' : '#a9d8ff',
      S: '#f5f1c8',
      M: '#ffe9a3',
      Y: '#ffd24a',
      C: '#ffffff',
    };
    return { url: svgSheet(frames, pal), frames: frames.length };
  });
}
