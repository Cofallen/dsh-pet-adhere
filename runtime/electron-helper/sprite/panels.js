/** 桌面设置和可滚动的工作、对话记录。 */
'use strict';

const DESKTOP_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
const DESKTOP_WORK_TITLES = {
  thinking: '梳理任务',
  working: '执行中',
  result: '整理结果',
  waiting: '等待你确认',
  success: '这一轮搞定啦，真棒！',
  error: '这一步需要关注',
};

function panelElement(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function panelButton(label, handler) {
  const button = panelElement('button', 'pet-panel-button', label);
  button.type = 'button';
  button.addEventListener('click', handler);
  return button;
}

Object.assign(PetSprite.prototype, {
  initDesktopPanels() {
    this.desktopPanel = null;
    this.workRuns = new Map();
    this.lastWorkRun = null;
    this.desktopPreferenceKey = 'dsh-pet.desktop.preferences.' + this.pet.id;
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(this.desktopPreferenceKey) || '{}') ?? {};
    } catch {
      // 显示仍可用，用户可以在这次运行里改设置。
    }
    this.desktopPreferences = {
      rate: DESKTOP_RATES.includes(saved.rate) ? saved.rate : null,
      workBubbles: saved.workBubbles !== false,
      largeText: saved.largeText === true,
    };
  },

  applyDesktopPreferences(message) {
    this.syncInteractionPlaybackRate();
    this.el.classList.toggle('pet-large-text', this.desktopPreferences.largeText);
    this.renderBubble();
    try {
      localStorage.setItem(this.desktopPreferenceKey, JSON.stringify(this.desktopPreferences));
      message.textContent = '';
    } catch {
      message.textContent = '设置已应用到当前窗口，暂时无法保存。';
    }
  },

  openDesktopPanel(title, kind) {
    this.closeDesktopPanel();
    const panel = panelElement(
      'section',
      'pet-desktop-panel' + (this.desktopPreferences.largeText ? ' pet-large-text' : ''),
    );
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', title);
    const header = panelElement('header', 'pet-panel-header');
    const close = panelButton('关闭', () => this.closeDesktopPanel());
    header.append(panelElement('strong', '', title), close);
    panel.append(header);
    panel.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        this.closeDesktopPanel();
      }
    });
    document.body.append(panel);
    this.desktopPanel = { panel, kind };
    this.positionDesktopPanel();
    this.syncInputBusy();
    window.petBridge?.requestKeyboardFocus?.();
    close.focus({ preventScroll: true });
    return panel;
  },

  closeDesktopPanel() {
    if (!this.desktopPanel) return;
    this.desktopPanel.panel.remove();
    this.desktopPanel = null;
    this.syncInputBusy();
  },

  positionDesktopPanel() {
    if (!this.desktopPanel) return;
    const { panel } = this.desktopPanel;
    const area = this.visibleClampRect() ?? { x: 0, y: 0, w: innerWidth, h: innerHeight };
    const gap = 10;
    const hit = this.hit.getBoundingClientRect();
    panel.style.maxWidth = Math.max(40, area.w - gap * 2) + 'px';
    panel.style.maxHeight = Math.max(40, area.h - gap * 2) + 'px';
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const right = area.x + area.w - gap;
    const bottom = area.y + area.h - gap;
    const side = hit.right + gap + width <= right ? hit.right + gap : hit.left - width - gap;
    const x = Math.max(area.x + gap, Math.min(side, right - width));
    const y = Math.max(area.y + gap, Math.min(hit.top + (hit.height - height) / 2, bottom - height));
    panel.style.left = x + 'px';
    panel.style.top = y + 'px';
  },

  showDesktopSettings() {
    const panel = this.openDesktopPanel('桌宠设置', 'settings');
    const status = panelElement('p', 'pet-panel-note');
    status.setAttribute('role', 'status');
    const options = this.desktopPreferences;
    const rate = panelElement('select');
    for (const value of [null, ...DESKTOP_RATES]) {
      const item = new Option(value === null ? '自动（待机 1×，互动 1.25×）' : value + '×', String(value));
      item.selected = value === options.rate;
      rate.add(item);
    }
    const rateRow = panelElement('label', 'pet-panel-control');
    rateRow.append(panelElement('span', '', '动作倍率'), rate);
    rate.addEventListener('change', () => {
      const multiplier = Number(rate.value);
      options.rate = DESKTOP_RATES.includes(multiplier) ? multiplier : null;
      this.applyDesktopPreferences(status);
    });
    panel.append(rateRow);
    for (const [key, label] of [
      ['workBubbles', '显示工作气泡'],
      ['largeText', '放大气泡和记录文字'],
    ]) {
      const row = panelElement('label', 'pet-panel-control');
      const checkbox = panelElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = options[key];
      checkbox.addEventListener('change', () => {
        options[key] = checkbox.checked;
        panel.classList.toggle('pet-large-text', options.largeText);
        this.applyDesktopPreferences(status);
        this.positionDesktopPanel();
      });
      row.append(panelElement('span', '', label), checkbox);
      panel.append(row);
    }
    panel.append(status);
    this.positionDesktopPanel();
    this.syncInputRegions();
  },

  rememberWorkStatus(state, sessionId, task, text) {
    const key = sessionId ?? '';
    let run = this.workRuns.get(key);
    if (!run || (state === 'thinking' && run.state !== 'thinking')) {
      run = { sessionId, state, text, steps: new Map(), ended: false, reply: '' };
      this.workRuns.delete(key);
      this.workRuns.set(key, run);
      if (this.workRuns.size > 12) this.workRuns.delete(this.workRuns.keys().next().value);
    }
    run.state = state;
    run.text = text;
    run.ended = state === 'success' || state === 'error';
    const match = typeof task === 'string' && /^第\s*(\d+)\s*步\s*·\s*(.+)$/u.exec(task);
    if (match) {
      run.steps.set(Number(match[1]), match[2]);
      if (run.steps.size > 24) run.steps.delete(run.steps.keys().next().value);
    }
    this.lastWorkRun = run;
    if (
      this.desktopPanel?.kind === 'work' &&
      (!this.desktopPanel.run || this.desktopPanel.run.sessionId === sessionId)
    ) {
      this.desktopPanel.run = run;
    }
    this.refreshWorkPanel(run);
  },

  rememberWorkReply(frame) {
    const run = typeof frame?.sessionId === 'string' ? this.workRuns.get(frame.sessionId) : null;
    const event = frame?.event;
    if (!run?.ended || frame.type !== 'session/event' || event?.type !== 'turn/end') return;
    const reason = event.data?.reason;
    const matchingState = reason?.kind === 'completed' ? 'success' : 'error';
    if (run.state !== matchingState) return;
    const reply = event.data?.text || reason?.error?.message;
    if (typeof reply !== 'string' || !reply.trim()) return;
    run.reply = reply.trim().slice(0, 600);
    this.refreshWorkPanel(run);
    if (this.lastWorkRun === run && this.workOn) this.renderBubble();
  },

  workContent(run, compact) {
    const fragment = document.createDocumentFragment();
    if (!run) {
      fragment.append(panelElement('p', 'pet-panel-note', '本次启动后还没有收到工作进度。'));
      return fragment;
    }
    fragment.append(panelElement('strong', 'pet-work-title', DESKTOP_WORK_TITLES[run.state]));
    const currentStep = run.text?.match(/^第\s*(\d+)\s*步/u);
    if (run.text && run.text !== DESKTOP_WORK_TITLES[run.state] && (compact || !currentStep)) {
      fragment.append(panelElement('p', 'pet-work-current', run.text));
    }
    if (run.reply) fragment.append(panelElement('p', 'pet-work-reply', run.reply));
    const steps = [...run.steps].sort(([a], [b]) => a - b);
    const previous = compact ? steps.filter(([number]) => Number(currentStep?.[1]) !== number).slice(-3) : steps;
    if (previous.length) {
      const list = panelElement('ol', 'pet-work-steps');
      for (const [index, text] of previous) {
        const item = panelElement('li', '', text);
        item.value = index;
        list.append(item);
      }
      fragment.append(list);
    }
    return fragment;
  },

  showDesktopWork() {
    const panel = this.openDesktopPanel('工作详情', 'work');
    const content = panelElement('div', 'pet-panel-scroll');
    const actions = panelElement('footer', 'pet-panel-actions');
    const open = panelButton('打开 DSH', () => this.openWorkSession(this.desktopPanel?.run?.sessionId));
    actions.append(open);
    panel.append(content, actions);
    this.desktopPanel.content = content;
    this.desktopPanel.run = this.lastWorkRun;
    this.desktopPanel.open = open;
    this.refreshWorkPanel(this.lastWorkRun);
  },

  refreshWorkPanel(run) {
    const view = this.desktopPanel;
    if (view?.kind !== 'work' || view.run !== run) return;
    const content = view.content;
    const atBottom = content.scrollHeight - content.clientHeight - content.scrollTop < 8;
    const scrollTop = content.scrollTop;
    content.replaceChildren(this.workContent(run, false));
    view.open.hidden = !run?.sessionId;
    this.positionDesktopPanel();
    content.scrollTop = atBottom ? content.scrollHeight : scrollTop;
    this.syncInputRegions();
  },

  async showDesktopTranscript() {
    const panel = this.openDesktopPanel('桌宠对话记录', 'transcript');
    const content = panelElement('div', 'pet-panel-scroll pet-transcript');
    content.textContent = '正在读取对话记录…';
    const actions = panelElement('footer', 'pet-panel-actions');
    actions.append(panelButton('继续对话', () => this.showChatFromMenu()));
    panel.append(content, actions);
    this.positionDesktopPanel();
    try {
      const response = await fetch(BASE + '/chat?rounds=20&pet=' + encodeURIComponent(this.pet.id), {
        cache: 'no-store',
      });
      const data = await response.json();
      if (!response.ok || !data.ok || !Array.isArray(data.messages)) throw new Error('history unavailable');
      if (this.desktopPanel?.panel !== panel) return;
      content.replaceChildren();
      for (const message of data.messages) {
        if (!message || typeof message.content !== 'string' || !['user', 'assistant'].includes(message.role)) continue;
        const entry = panelElement('article', 'pet-transcript-entry ' + message.role);
        entry.append(panelElement('strong', '', message.role === 'user' ? '你' : this.pet.name));
        entry.append(panelElement('p', '', message.content));
        content.append(entry);
      }
      if (!content.childElementCount) content.textContent = '还没有对话记录。';
    } catch {
      if (this.desktopPanel?.panel !== panel) return;
      content.textContent = '暂时无法读取对话记录。';
    }
    this.positionDesktopPanel();
    content.scrollTop = content.scrollHeight;
    this.syncInputRegions();
  },
});
