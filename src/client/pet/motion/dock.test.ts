/**
 * 贴边吸附与点击台词（src/client/pet/motion/drag.ts）的契约测试：
 * 松手贴边、贴边单击只探头、贴边双击滑出、普通单击/双击各说一句。
 * 用假 DOM、假视口与假 rAF 驱动，断言落在 commitPlace 与 say 的记录上。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_PHYSICS } from '../../../shared/physics/constants.ts';
import { createDrag, type DragCard } from './drag.ts';
import { CLICK_LINES, DOUBLE_LINES, DOCK_LINES, DOCK_PEEK_LINES, UNDOCK_LINES } from '../lines.ts';

/** 假根元素：只留拖拽用到的几个方法。 */
function fakeEl() {
  const classes = new Set<string>();
  return {
    classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) },
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    hasPointerCapture: () => true,
    dispatchEvent: () => true,
    style: { transform: '' },
    getBoundingClientRect: () => ({ left: 400, top: 300, right: 600, bottom: 412.5, width: 200, height: 112.5 }),
  };
}

/** 造一个指针事件；只需要处理器读到的字段。 */
function pointer(el: ReturnType<typeof fakeEl>, x: number, y: number) {
  return {
    button: 0,
    pointerId: 1,
    pointerType: 'mouse',
    clientX: x,
    clientY: y,
    currentTarget: el as unknown as HTMLDivElement,
  } as unknown as React.PointerEvent<HTMLDivElement>;
}

/** 假视口：innerWidth 决定吸附判定。 */
function withViewport(width: number) {
  const scope = globalThis as { window?: unknown };
  const previous = scope.window;
  scope.window = {
    innerWidth: width,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  return {
    restore(): void {
      scope.window = previous;
    },
  };
}

/** 假时钟 + 假 rAF：双击判定、「刚拖完」窗口与弹簧跟随都要它们。 */
function withFakeClock() {
  const scope = globalThis as { requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown };
  const previousRaf = scope.requestAnimationFrame;
  const previousCancel = scope.cancelAnimationFrame;
  const previous = performance.now;
  let now = 100000;
  let seq = 0;
  const pending = new Set<number>();
  scope.requestAnimationFrame = (cb: () => void) => {
    const id = ++seq;
    pending.add(id);
    // 不真跑回调：本测试只关心落点与台词，弹簧跟随的中间态无关。
    void cb;
    return id;
  };
  scope.cancelAnimationFrame = (id: number) => {
    pending.delete(id);
  };
  performance.now = () => now;
  return {
    advance(ms: number): void {
      now += ms;
    },
    restore(): void {
      performance.now = previous;
      scope.requestAnimationFrame = previousRaf;
      scope.cancelAnimationFrame = previousCancel;
    },
  };
}

/** 造一套能力 + 记录；commitPlace 会同时更新 box，贴近真实实现。 */
function harness() {
  const el = fakeEl();
  let box: { x: number; y: number } | null = { x: 400, y: 300 };
  let docked: 'left' | 'right' | null = null;
  const said: string[] = [];
  const places: Array<{ x: number; y: number }> = [];
  const plays: string[] = [];
  const card: DragCard = {
    petId: 'main',
    size: 200,
    halfW: 100,
    halfH: 56.25,
    physics: DEFAULT_PHYSICS,
    dragAnims: ['drag1'],
    clickAnims: ['click1'],
    idleAnims: ['idle1'],
    currentAnim: 'idle1',
    setOnce: () => {},
    playAnim: (name) => plays.push(name),
    bumpSeq: () => {},
    markSquash: () => {},
    resumeWork: () => false,
    stopAutonomy: () => {},
    stopFlight: () => {},
    startFlight: () => {},
    isFrozen: () => false,
    releaseLock: () => {},
    grabVelocity: () => null,
    playClickSound: () => {},
    tipOn: () => false,
    placeTip: () => {},
    setTipOn: () => {},
    root: () => el as unknown as HTMLDivElement,
    box: () => box,
    setBox: (next) => {
      box = next;
    },
    commitPlace: (point) => {
      places.push(point);
      box = point;
    },
    setDock: (edge) => {
      docked = edge;
    },
    say: (text) => said.push(text),
  };
  return {
    drag: createDrag(() => card),
    el,
    said,
    places,
    get docked(): 'left' | 'right' | null {
      return docked;
    },
    plays,
    setBox: (next: { x: number; y: number }) => {
      box = next;
    },
  };
}

/**
 * 走一次「慢速拖动后松手」，落点由 setBox 直接给定。
 *
 * @param h - harness。
 * @param clock - 假时钟。
 * @param landingX - 松手时的包围盒左边界（px）。
 */
function dropAt(h: ReturnType<typeof harness>, clock: ReturnType<typeof withFakeClock>, landingX: number): void {
  h.drag.onPointerDown(pointer(h.el, 500, 350));
  clock.advance(50);
  h.drag.onPointerMove(pointer(h.el, 540, 350));
  clock.advance(50);
  h.setBox({ x: landingX, y: 300 });
  clock.advance(400); // 停顿够久：估算不出速度，走「原地放下」
  h.drag.onPointerUp(pointer(h.el, 540, 350));
}

describe('贴边吸附', () => {
  test('左侧 32px 内松手：贴到 x=0 并说一句', () => {
    const viewport = withViewport(1000);
    const clock = withFakeClock();
    try {
      const h = harness();
      dropAt(h, clock, 10);
      assert.equal(h.drag.dockEdge(), 'left');
      assert.equal(h.docked, 'left', '要通知渲染层换成探头姿势');
      assert.deepEqual(h.places.at(-1), { x: 0, y: 300 });
      assert.equal(h.said.length, 1);
      assert.ok(DOCK_LINES.includes(h.said[0] as string));
    } finally {
      clock.restore();
      viewport.restore();
    }
  });

  test('右侧 32px 内松手：贴到右边缘', () => {
    const viewport = withViewport(1000);
    const clock = withFakeClock();
    try {
      const h = harness();
      dropAt(h, clock, 810);
      assert.equal(h.drag.dockEdge(), 'right');
      assert.deepEqual(h.places.at(-1), { x: 800, y: 300 });
    } finally {
      clock.restore();
      viewport.restore();
    }
  });

  test('离边缘远的正常放下：不吸附，也不说贴边台词', () => {
    const viewport = withViewport(1000);
    const clock = withFakeClock();
    try {
      const h = harness();
      dropAt(h, clock, 400);
      assert.equal(h.drag.dockEdge(), null);
      assert.deepEqual(h.places.at(-1), { x: 400, y: 300 });
      assert.equal(h.said.length, 0);
    } finally {
      clock.restore();
      viewport.restore();
    }
  });
});

describe('贴边状态下的点击', () => {
  test('单击只探头：说探头台词、位置不动', () => {
    const viewport = withViewport(1000);
    const clock = withFakeClock();
    try {
      const h = harness();
      dropAt(h, clock, 10);
      const before = h.places.length;
      clock.advance(500);
      h.drag.onClick();
      assert.equal(h.drag.dockEdge(), 'left');
      assert.equal(h.places.length, before);
      assert.ok(DOCK_PEEK_LINES.includes(h.said.at(-1) as string));
    } finally {
      clock.restore();
      viewport.restore();
    }
  });

  test('双击滑出：解除吸附并往屏内挪 96px', () => {
    const viewport = withViewport(1000);
    const clock = withFakeClock();
    try {
      const h = harness();
      dropAt(h, clock, 10);
      clock.advance(500);
      h.drag.onClick();
      h.drag.onClick(); // 同一时刻的第二下 = 双击
      assert.equal(h.drag.dockEdge(), null);
      assert.equal(h.docked, null, '脱离时要收起探头姿势');
      assert.equal(h.places.at(-1)?.x, 96);
      assert.ok(UNDOCK_LINES.includes(h.said.at(-1) as string));
    } finally {
      clock.restore();
      viewport.restore();
    }
  });

  test('贴边后拖动：先解除吸附再跟手', () => {
    const viewport = withViewport(1000);
    const clock = withFakeClock();
    try {
      const h = harness();
      dropAt(h, clock, 10);
      clock.advance(500);
      h.drag.onPointerDown(pointer(h.el, 40, 350));
      clock.advance(20);
      h.drag.onPointerMove(pointer(h.el, 300, 350));
      assert.equal(h.drag.dockEdge(), null);
    } finally {
      clock.restore();
      viewport.restore();
    }
  });
});

describe('普通状态的点击台词', () => {
  test('单击：播点击动画并说一句单击台词', () => {
    const viewport = withViewport(1000);
    const clock = withFakeClock();
    try {
      const h = harness();
      h.drag.onClick();
      assert.deepEqual(h.plays, ['click1']);
      assert.equal(h.said.length, 1);
      assert.ok(CLICK_LINES.includes(h.said[0] as string));
    } finally {
      clock.restore();
      viewport.restore();
    }
  });

  test('260ms 内的第二下：换成双击台词', () => {
    const viewport = withViewport(1000);
    const clock = withFakeClock();
    try {
      const h = harness();
      h.drag.onClick();
      clock.advance(120);
      h.drag.onClick();
      assert.equal(h.said.length, 2);
      assert.ok(DOUBLE_LINES.includes(h.said[1] as string));
    } finally {
      clock.restore();
      viewport.restore();
    }
  });

  test('超过 260ms 的两次点击各算单击', () => {
    const viewport = withViewport(1000);
    const clock = withFakeClock();
    try {
      const h = harness();
      h.drag.onClick();
      clock.advance(400);
      h.drag.onClick();
      assert.ok(CLICK_LINES.includes(h.said[0] as string));
      assert.ok(CLICK_LINES.includes(h.said[1] as string));
    } finally {
      clock.restore();
      viewport.restore();
    }
  });
});
