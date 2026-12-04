/**
 * 指针与命中：按下/移动/抬起、点击、可交互区同步与输入租约上报。
 *
 * PetSprite 由 sprite.js 定义，本文件只往原型上挂方法，必须在其后加载。
 * 副作用是 DOM 事件与 IPC（setInteractive / syncInputBusy），不碰播放与运动状态机。
 * @module dsh-pet/runtime/electron-helper/sprite-input
 */
'use strict';

const DESKTOP_DOCK_GAP = 20;
const DESKTOP_DOCK_EXPOSURE = 0.55;
const DESKTOP_DOUBLE_CLICK_MS = 260;
const DESKTOP_CLICK_LINES = [
  '戳我干嘛，鱼鳞都要掉啦。',
  '唔……这条鱼正在思考，别打断。',
  '嗯？吃的？是吃的吗！',
  '摸一下要记一笔的哦。',
  '再戳我就把魔方藏起来。',
];
const DESKTOP_DOUBLE_LINES = [
  '两下！记账要收双倍小鱼干。',
  '被摸了两下，感觉整个人都要浮起来了。',
  '好啦好啦，我醒了，别戳了。',
  '双击是「开饭」的意思吧？一定是吧。',
];

Object.assign(PetSprite.prototype, {
  onPointerDown(e) {
    // 只认左键：右键进入拖拽判定会与右键菜单打架
    if (e.button !== 0) return;
    // 占用锁：用户点了或拖了这只宠物 = 用户接管，立刻撤掉第三方占用。这是唯一一处「渲染端 → 宿主」
    // 的锁上报——宿主看不见鼠标，而锁在它手里（/lock/release 的 force 形态）。
    // 先本地解冻再上报：等叶子往返会让宠物「点了半天才动」，而此刻 frozen 为真说明这次释放必然成功。
    if (this.frozen) {
      if (this.lockTimer !== null) {
        window.clearTimeout(this.lockTimer);
        this.lockTimer = null;
      }
      this.applyFreeze(false);
      S.postAction(BASE + '/lock/release?pet=' + encodeURIComponent(this.pet.id), { force: true }).then((ok) => {
        if (!ok) console.warn('[dsh-pet] 用户接管上报未送达 pet=' + this.pet.id);
      });
    }
    // 抓取速度日志：stopThrow 之前读，否则飞行速度就没了；静止时记录 0
    const grabState = this.throwState;
    console.log(
      '[dsh-pet] ' +
        new Date().toTimeString().slice(0, 8) +
        ' pet=' +
        this.pet.id +
        ' grab vx=' +
        (grabState ? Math.round(grabState.vx) : 0) +
        ' vy=' +
        (grabState ? Math.round(grabState.vy) : 0) +
        ' |v|=' +
        (grabState ? Math.round(Math.hypot(grabState.vx, grabState.vy)) : 0),
    );
    // 点击积分：按下瞬间即触发（不等松开）。读 stopThrow 之前的飞行速度，达标就爆发 + 弹窗；
    // pressScoreFired 标记本次按下已触发，松开的 click 据此不再重复弹、也不再播普通点击动画。
    this.pressScoreFired = false;
    // 修饰键+点击是「呼出 DSH」快捷键：不弹积分，避免快捷键顺手刷分
    if (grabState && !isOpenShortcut(e)) {
      const grabSpeed = Math.hypot(grabState.vx, grabState.vy);
      if (grabSpeed >= S.SCORE_MIN_SPEED) {
        this.pressScoreFired = true;
        console.log(
          '[dsh-pet] ' +
            new Date().toTimeString().slice(0, 8) +
            ' pet=' +
            this.pet.id +
            ' click-score speed=' +
            Math.round(grabSpeed) +
            ' size=' +
            this.size +
            ' -> +' +
            S.clickScore(grabSpeed, this.size),
        );
        S.spawnScoreBurst(e.clientX, e.clientY);
        S.mountScorePopup({
          x: e.clientX,
          y: e.clientY,
          score: S.clickScore(grabSpeed, this.size),
          speed: grabSpeed,
          size: this.pet.size,
        });
      }
    }
    this.stopThrow(); // 空中抓取：从当前落点开始新拖拽（this.pos 实时）
    this.stopMove();
    this.hit.classList.add('dragging');
    // 收起悬浮提示：拖拽期间指针始终在身体内，不主动收提示会跟着宠物一路飘（松手后由 onPointerUp 复位）
    this.setTip(false);
    try {
      this.hit.setPointerCapture(e.pointerId);
    } catch {
      /* 忽略捕获失败 */
    }
    // 记录按下时的指针屏幕坐标与宠物窗口位置：增量全部用 screenX/Y 算——屏幕坐标与窗口位置无关，
    // 不受窗口逐帧移动影响（window.screenX 会滞后/缓存）；物理像素 ÷scale 进 CSS 系。
    this.dragState = {
      active: true,
      dragging: false,
      sx: toLocal(e.screenX),
      sy: toLocal(e.screenY),
      petX: this.pos.x,
      petY: this.pos.y,
    };
    // 拖拽信号：主进程兜底通道按光标与窗口矩形判定，而窗口比身体大一圈；拖拽中宠物滞后于光标，
    // 光标可能出窗 → 翻回穿透 → 收不到 pointermove/pointerup。这里上报「我正在用输入」。
    this.syncInputBusy();
  },

  onPointerMove(e) {
    const d = this.dragState;
    if (!d.active) return;
    // 阈值判定用屏幕坐标增量（clientX 会随窗口移动变化，屏幕坐标稳定）；÷scale 进 CSS 系
    const screenX = toLocal(e.screenX);
    const screenY = toLocal(e.screenY);
    const dx = screenX - d.sx;
    const dy = screenY - d.sy;
    if (!d.dragging) {
      if (Math.hypot(dx, dy) < S.DRAG_THRESHOLD) return;
      d.dragging = true;
      this.syncInputBusy(); // 捕获输入后再移动窗口或更新命中区。
      this.lastClickAt = -Infinity;
      this.stopSquash();
      this.pendingSquash = false;
      if (this.dock) {
        const { dx: dockX, dy: dockY, angle, scale } = this.dock;
        const side = Math.sign(angle);
        // 把抓取点反转回直立帧，离开吸附后仍抓住原来的部位。
        const x = d.sx - VIEW.x - d.petX - this.halfW - dockX;
        const y = d.sy - VIEW.y - d.petY - this.halfH - this.bottomPad - dockY;
        d.petX += x + dockX - ((x + side * y) * Math.SQRT1_2) / scale;
        d.petY += y + dockY - ((y - side * x) * Math.SQRT1_2) / scale;
        this.clearDock();
      }
      if (this.animations.drag.length && !this.sleeping) {
        this.clearClickLine();
        this.renderBubble();
        this.el.classList.add('is-lifted');
        this.switchTo(S.pick(this.animations.drag), false);
      }
    }
    const panel = S.resolveRect(PANELS, screenX - VIEW.x, screenY - VIEW.y);
    d.dockArea = panel ? this.dockAreaForPanel(panel) : null;
    d.area =
      panel && !CONFIG.isWindowClampedToWorkArea ? { ...d.dockArea, x: panel.x, width: panel.width } : d.dockArea;
    d.target = { x: d.petX + dx, y: d.petY + dy };
    this.sendBounds(d.target.x, d.target.y, d.area);
  },

  dragHorizontalOutline() {
    const outline = this.dragState.outline;
    if (!outline) return [0, this.size];
    const [left, right] = outline;
    const bounds = this.facing === 'right' ? [640 - right, 640 - left] : outline;
    return bounds.map((x) => (x * this.size) / 640);
  },

  onPointerUp(e) {
    const d = this.dragState;
    if (!d.active || (e?.type === 'pointerup' && e.button !== 0)) return;
    const wasDragging = d.dragging;
    d.active = false;
    d.dragging = false;
    this.hit.classList.remove('dragging');
    this.el.classList.remove('is-lifted');
    this.syncInputBusy(); // 拖拽结束：交还给常规判定（幂等，非拖拽时多调一次不发 IPC）
    // 提示复位：点击/拖拽期间收起，指针仍在命中区内就恢复。用 hitRect 而不是 getBoundingClientRect
    // ——命中区是窗口坐标里的权威几何，与 onMouseMove 同源。必须留在 syncInputBusy() 之后：
    // 源码守卫只扫本函数开头 400 字符找上报调用，插到前面会把上报挤出窗口。
    if (e && Number.isFinite(e.clientX)) {
      const px = e.clientX - this.winOffset.x;
      const py = e.clientY - this.winOffset.y;
      // 先按松手位置更新光标再摆位/显示，否则会重现拖拽前的位置（与浏览器 placeTip 同一处理）
      this.tipCursor = {
        x: this.pos.x - this.winOffset.x + e.clientX,
        y: this.pos.y - this.winOffset.y + e.clientY,
      };
      this.setTip(this.hitContains(px, py));
    }
    if (wasDragging) {
      this.justDragged = true;
      setTimeout(() => {
        this.justDragged = false;
      }, 100);
      if (e && Number.isFinite(e.screenX)) {
        // 原始输入留痕（实机排查用：验证指针屏幕坐标与窗口位移是否一致，如 DPI 缩放问题）
        window.__dshPetDebug.lastDragRaw = {
          petX: d.petX,
          petY: d.petY,
          sxDown: d.sx,
          syDown: d.sy,
          xUp: e.screenX,
          yUp: e.screenY,
        };
      }
      // 以角色的不透明部分判定贴边，透明视频边缘不计入。
      const area = d.area ?? S.resolveRect(WORK_AREAS, this.pos.x + this.halfW, this.pos.y + this.halfH);
      const [left, right] = this.dragHorizontalOutline();
      const leftGap = area ? Math.abs(this.pos.x + left - area.x) : Infinity;
      const rightGap = area ? Math.abs(area.x + area.width - this.pos.x - right) : Infinity;
      let edge = null;
      if (e && Math.min(leftGap, rightGap) <= toLocal(DESKTOP_DOCK_GAP)) {
        edge = leftGap <= rightGap ? 'left' : 'right';
      }
      this.settleDrag(edge, edge ? (d.dockArea ?? area) : null, this.pos.y);
      if (!this.sleeping && !this.resumeWorkStatusAnim() && this.animations.idle.length) {
        this.playOnce(S.pick(this.animations.idle, this.anim));
      }
    }
  },

  dockAreaForPanel(panel) {
    // 显示器变化后重新取可用工作区，和白龙娘一致。
    return WORK_AREAS[PANELS.indexOf(panel)] ?? panel;
  },

  settleDrag(edge, area, y) {
    let x = this.pos.x;
    if (edge) {
      this.setTip(false);
      this.dock = { edge, area };
      x = edge === 'left' ? area.x : area.x + area.width - this.size;
      this.sendBounds(x, y);
    }
    this.syncInteractionPlaybackRate();
    this.customPos = { rx: (this.pos.x + this.halfW) / VIEW.w, ry: (this.pos.y + this.halfH) / VIEW.h };
    window.__dshPetDebug.lastDragRelease = { x: this.pos.x, y: this.pos.y, edge };
  },

  clearDock() {
    if (!this.dock) return;
    this.dock = null;
    this.syncInteractionPlaybackRate();
    this.renderDock();
    this.positionDockBubble();
  },

  renderDock() {
    if (!this.dock) {
      this.stage.style.transform = 'translateY(' + this.bottomPad + 'px)';
      this.stageClip.style.clipPath = '';
      delete this.el.dataset.dock;
      return;
    }
    const { edge, area } = this.dock;
    const left = edge === 'left';
    const side = left ? 1 : -1;
    const hit = this.hitRect;
    // 白龙娘把首张待机帧的非透明矩形旋转后对齐，整只角色由工作区边缘裁剪。
    const frame = this.dockIdleFrame ?? this.dockFallbackFrame ?? [200, 50, 440, 335];
    let [x0, y0, x1, y1] = frame;
    if (this.facing === 'right') [x0, x1] = [640 - x1, 640 - x0];
    const unit = (this.size * Math.SQRT1_2) / 640;
    const minX = ((left ? x0 - y1 : x0 + y0) - (320 - side * 180)) * unit;
    const maxX = ((left ? x1 - y0 : x1 + y1) - (320 - side * 180)) * unit;
    const [minDiff, maxDiff, minSum, maxSum] = this.dockProjection ?? [-360, 640, 0, 1000];
    const verticalMin = left
      ? this.facing === 'right'
        ? 640 - maxDiff
        : minSum
      : this.facing === 'right'
        ? minSum - 640
        : -maxDiff;
    const verticalMax = left
      ? this.facing === 'right'
        ? 640 - minDiff
        : maxSum
      : this.facing === 'right'
        ? maxSum - 640
        : -minDiff;
    const minY = (verticalMin - (180 + side * 320)) * unit;
    const maxY = (verticalMax - (180 + side * 320)) * unit;
    const width = maxX - minX;
    const height = maxY - minY;
    const scale = Math.min(1, area.width / width, area.height / height);
    // 默认角色的发梢与白龙娘右吸附的左轮廓对齐，预留约 8px（520px 画布）。
    const outlineAlignment = this.animations.idle[0] === '待机呼吸休闲' ? this.size * 0.015 : 0;
    const visibleWidth = Math.min(width, width * DESKTOP_DOCK_EXPOSURE + outlineAlignment) * scale;
    const edgeX = left ? area.x : area.x + area.width;
    const centerX = left ? edgeX + visibleWidth - maxX * scale : edgeX - visibleWidth - minX * scale;
    const normalY = this.pos.y + this.halfH + this.bottomPad;
    const top = area.y - minY * scale;
    const bottom = area.y + area.height - maxY * scale;
    const centerY = Math.min(bottom, Math.max(top, normalY));
    const dx = centerX - this.pos.x - this.halfW;
    const dy = centerY - normalY;
    const angle = side * 45;
    const hitX = hit.x + hit.w / 2 - this.halfW;
    const hitY = hit.y + hit.h / 2 - this.bottomPad - this.halfH;
    this.dock.dx = dx;
    this.dock.dy = dy;
    this.dock.scale = scale;
    this.dock.angle = angle;
    this.dock.edgeX = edgeX;
    this.dock.visibleWidth = visibleWidth;
    this.dock.hit = {
      x: centerX - this.pos.x + (hitX - side * hitY) * Math.SQRT1_2 * scale,
      y: centerY - this.pos.y + (hitY + side * hitX) * Math.SQRT1_2 * scale,
    };
    this.stage.style.transform = `translate(${dx}px, ${this.bottomPad + dy}px) rotate(${angle}deg) scale(${scale})`;
    const overflow = -this.size + 'px';
    const clipLeft = left ? edgeX - this.pos.x + 'px' : overflow;
    const clipRight = left ? overflow : this.pos.x + this.size - edgeX + 'px';
    this.stageClip.style.clipPath = `inset(${overflow} ${clipRight} ${overflow} ${clipLeft})`;
    this.el.dataset.dock = edge;
    this.positionDockBubble();
  },

  hitContains(x, y) {
    const r = this.hitRect;
    if (!this.dock) return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    const { angle, hit, edgeX, scale } = this.dock;
    const side = Math.sign(angle);
    if (side * (this.pos.x + x - edgeX) < 0) return false;
    const localX = (x - hit.x + side * (y - hit.y)) * Math.SQRT1_2;
    const localY = (y - hit.y - side * (x - hit.x)) * Math.SQRT1_2;
    return Math.abs(localX) <= (r.w * scale) / 2 && Math.abs(localY) <= (r.h * scale) / 2;
  },

  /**
   * 本窗口是否必须保持可交互（= 我正在用这个窗口的鼠标输入）。
   *
   * 来源是拖拽中 / 右键菜单开着 / 对话或待办弹窗开着（外加可点的余额气泡）：它们都靠窗口级鼠标事件驱动，
   * 窗口一变回穿透输入链就断（拖拽定格、松手也没人报 pointerup）。
   * 这是渲染端专有的知识，主进程无从推断；同时上报控件矩形，菜单/聊天框外仍继续穿透。
   */
  inputBusy() {
    // 可点的气泡（余额翻页、工作气泡跳会话）同样是来源：它们长在窗口里、靠窗口级 click 触发，
    // 却悬在平时穿透的余量区，正需要借 busy + 控件矩形把它们圈出来。
    return (
      this.dragState.active ||
      this.menuOpen ||
      this.chatOpen ||
      this.todoOpen ||
      !!this.desktopPanel ||
      this.balanceClickable() ||
      this.workClickable()
    );
  },

  /** 余额气泡当前有几页：规则归共享层（与每页内容同源），这里只补「还没有结果」的兜底。 */
  balancePageCount() {
    const s = this.balanceState;
    return s ? S.balancePageCount(s) : 1;
  },

  /** 余额气泡此刻是否可点切页：页数多于 1 且气泡正在显示。 */
  balanceClickable() {
    if (!this.bubbleOn || this.balanceWrap) return false;
    return this.balancePageCount() > 1;
  },

  /** 工作气泡此刻是否可点：它正占着气泡槽，且拿到了可跳转的会话。 */
  workClickable() {
    return this.bubbleSlot === 'work' && !this.todoOpen;
  },

  /**
   * 上报一次「要不要保持可交互」。所有状态变化点都走这里（幂等，值没变不发 IPC）。
   * 与 setInteractive 的分工：后者表达光标在不在身体上，本方法表达我有没有在用输入（优先级更高）。
   */
  syncInputBusy() {
    this.syncInputRegions();
    const busy = this.inputBusy();
    if (busy === this._inputBusy) return;
    this._inputBusy = busy;
    window.__dshPetDebug.inputBusy = busy;
    if (window.petBridge) window.petBridge.setInputBusy(busy);
  },

  syncInputRegions() {
    if (!window.petBridge || !window.petBridge.setInputRegions) return;
    const rects = [];
    // 控件矩形 = 主进程允许接收点击的区域，矩形外继续穿透。可点的余额气泡悬在余量区，不登记就点不到。
    const controls = [
      ...document.querySelectorAll(
        '.dsh-pet-menu-column, .dsh-pet-chat, .dsh-pet-todo, .pet-desktop-panel, .pet-bubble.is-clickable',
      ),
    ];
    for (const el of this.inputRegionElements) {
      if (!controls.includes(el)) {
        this.inputRegionResize.unobserve(el);
        this.inputRegionElements.delete(el);
      }
    }
    for (const el of controls) {
      if (!this.inputRegionElements.has(el)) {
        this.inputRegionElements.add(el);
        this.inputRegionResize.observe(el);
      }
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        rects.push({ x: toScreen(r.x), y: toScreen(r.y), width: toScreen(r.width), height: toScreen(r.height) });
      }
    }
    const input = { dragging: this.dragState.active, rects };
    const key = JSON.stringify(input);
    if (key === this._inputRegions) return;
    this._inputRegions = key;
    window.petBridge.setInputRegions(input);
  },

  setInteractive(flag) {
    const next = !!flag;
    if (next === this._interactive) return; // 只在状态变化时发 IPC，避免逐帧刷屏
    this._interactive = next;
    window.__dshPetDebug.interactive = next;
    if (window.petBridge) window.petBridge.setInteractive(next);
  },

  /**
   * 悬浮提示显隐。
   *
   * 由 onMouseMove 的「光标在不在身体命中区」驱动，而不是 pointerenter/leave：身体外整窗穿透，
   * 光标离开身体时 pointerleave 未必派发，提示会赖在屏幕上不走；几何判定与穿透翻转同源才只有一种口径。
   */
  onMouseMove(e) {
    // 拖拽态下所有按键已松开：说明 pointerup/pointercancel/lostpointercapture 全丢了，
    // 就地按松手收尾，否则 dragState.active 与 inputBusy 永久为 true（穿透永不恢复）。
    if (this.dragState.active && e.buttons === 0) {
      this.onPointerUp(e);
      return;
    }
    // 拖拽中窗口逐帧跟随光标，指针相对窗口有帧级抖动——强制保持可交互，绝不翻转（翻转会断拖拽）
    if (this.dragState.active) {
      this.setInteractive(true);
      return;
    }
    // 右键菜单/对话弹窗/待办面板开启：整窗保持可交互，关闭后恢复命中区判定
    if (this.menuOpen || this.chatOpen || this.todoOpen || this.desktopPanel) {
      this.syncInputRegions(); // 级联菜单按悬停增减面板，及时更新占用区域
      this.setInteractive(true);
      this.setTip(false); // 菜单/弹窗期间提示让位，不跟浮层抢注意力
      return;
    }
    // forwarded 事件坐标以窗口为原点；转换到 sprite 坐标要扣减本体在窗口内的偏移。异常时退回屏幕坐标推导：
    // ÷scale 后减去窗口屏幕原点即窗口内坐标（hitRect/pos 均为 CSS 系）。
    const wx = Number.isFinite(e.clientX) ? e.clientX : toLocal(e.screenX) - (this.pos.x + VIEW.x - this.winOffset.x);
    const wy = Number.isFinite(e.clientY) ? e.clientY : toLocal(e.screenY) - (this.pos.y + VIEW.y - this.winOffset.y);
    const px = wx - this.winOffset.x;
    const py = wy - this.winOffset.y;
    const inBody = this.hitContains(px, py);
    // 快捷键与拖拽都只在"光标在身体上"时生效，与提示/穿透同源，避免另一套判定
    this.hoverBody = inBody;
    // 光标存视口坐标（窗口原点 + 窗口内坐标）：窗口随宠物移动时贴光标不会漂。必须在 setTip 之前
    // 更新——setTip 变显隐时会立刻渲染一次，晚一步就会用上一次的光标摆位。
    if (inBody) this.tipCursor = { x: this.pos.x - this.winOffset.x + wx, y: this.pos.y - this.winOffset.y + wy };
    this.setInteractive(inBody);
    // 悬浮提示与可交互判定同源（同一个 inBody）：进身体出现，离开收起
    this.setTip(inBody);
    // 跟随光标：位置依赖光标，每次移动都要重摆（setTip 只在显隐变化时渲染）
    if (this.tipOn) this.renderTip();
  },

  onClick(e) {
    const d = this.dragState;
    if (d.active || d.dragging || this.justDragged) return;
    // Ctrl（macOS 为 Cmd）+ 左键 = 呼出 DSH：与菜单首项同一动作，只是快捷键——
    // 不播点击动画、也不参与积分，避免「摸一下宠物」变成「开窗口」。
    if (isOpenShortcut(e)) {
      this.lastClickAt = -Infinity;
      this.stopThrow();
      this.stopMove();
      if (window.petBridge) window.petBridge.openDshSite(ORIGIN);
      return;
    }
    // 积分判定已在 onPointerDown（按下即触发）完成：已触发过就只收手停住，不再播普通点击动画
    if (this.pressScoreFired) {
      this.pressScoreFired = false;
      this.lastClickAt = -Infinity;
      this.stopThrow();
      this.stopMove();
      return;
    }
    this.stopThrow(); // 点击飞行中的宠物 = 收手停住（再播点击回应）
    this.stopMove();
    // 睡觉：点一下就是叫醒。挤压与音效照常（手感与平时一致），但不播点击回应动画——
    // 叫醒的表现由 /wake 写回的 sleep 叶子驱动（end 播一遍，播完回随机链）。
    // 这里直接压当前前台那一帧：平时靠 pendingSquash 等新动画就位，这条路没有换源。
    if (this.sleeping) {
      playClickSound();
      const front = this.front === 0 ? this.videoA : this.videoB;
      if (front) this.startSquash(front);
      this.postSleepAction('wake');
      // 入睡过渡里被点：这次入睡作废，按普通点击播回应动画——「起来」那段不再播。
      // 先本地清状态：等叶子回来时 setSleep 会因「本来没睡」直接返回，不会插一段 end。
      if (this.sleepPhase === 'start') {
        this.sleeping = false;
        this.sleepSet = null;
        this.sleepPhase = null;
        if (this.animations.clicks.length) this.playOnce(S.pick(this.animations.clicks));
      }
      return;
    }
    // 点击音效与浏览器同位置：放在「按下已触发积分」的早退之后、点击动画判断之前
    playClickSound();
    const now = performance.now();
    const doubleClick = now - this.lastClickAt <= DESKTOP_DOUBLE_CLICK_MS;
    this.lastClickAt = doubleClick ? -Infinity : now;
    this.showClickLine(S.pick(doubleClick ? DESKTOP_DOUBLE_LINES : DESKTOP_CLICK_LINES));
    if (this.animations.clicks.length) {
      this.pendingSquash = true;
      this.playOnce(S.pick(this.animations.clicks));
    }
  },

  // 右键菜单（统一自绘组件：树与渲染都来自 shared-core 的同一份 menu 模块）
  // 菜单/弹窗可视矩形（窗口局部坐标）= 窗口 ∩ 工作区：宠物贴边时外扩余量伸出屏幕，窗口内固定定位的
  // 菜单会走进被屏幕裁掉的部分。把菜单约束到这个矩形内即可完整显示，窗口与宠物零移动；
  // 退化（可视区过小/窗口整体出屏）返回 null，调用方按窗口视口兜底。
});

Object.assign(PetSprite.prototype, {
  /**
   * 拖拽经过命中区：只处理带文件的拖拽。
   * 必须 preventDefault，否则窗口会把这个文件当导航打开（页面直接被替换）。
   */
  onDragOverImage(e) {
    if (!S.dragHasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  },

  /** 松手：第一张图片直接开对话并挂成待发送图；不是图片就当没发生。 */
  onDropImage(e) {
    const file = S.firstImageFile(e.dataTransfer);
    if (!file) return;
    e.preventDefault();
    this.showChatFromMenu(file);
  },

  /** 悬停快捷键：按住 M 说话、L 开对话、S 截图、Z 切换睡/醒、D 开关待办、1-4 切显示位置。 */
  onHotkey(e) {
    // 按住说话先判：它要吃掉按住期间的自动重复，晚一步就会被输入框收走
    if (this.hearHold.onKeyDown(e)) {
      e.preventDefault();
      return;
    }
    if (!this.hoverBody) return;
    const display = S.displayOfHotkey(e);
    if (display) {
      e.preventDefault();
      this.setPetDisplay(display);
      return;
    }
    if (S.isChatHotkey(e)) {
      e.preventDefault();
      this.showChatFromMenu();
      return;
    }
    if (S.isCaptureHotkey(e)) {
      e.preventDefault();
      this.screenshotFromShortcut();
      return;
    }
    if (S.isTodoHotkey(e)) {
      e.preventDefault();
      this.toggleTodo();
      return;
    }
    // 睡觉：与浏览器同为切换语义；该条目没配睡觉动画时整项无效（菜单里也不出现）
    if (S.isSleepHotkey(e) && Array.isArray(this.animations.sleep) && this.animations.sleep.length > 0) {
      e.preventDefault();
      this.postSleepAction(this.sleeping ? 'wake' : 'sleep');
    }
  },

  /** 松手：结束「按住说话」的那次录音（没在按住时什么都不做）。 */
  onHotkeyUp(e) {
    this.hearHold.onKeyUp(e);
  },
});
