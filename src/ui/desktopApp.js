// Claude 桌面应用模式（Artifact「Install as app」）。
//   · 在 Claude 桌面客户端里看到这个 Artifact 时：右下角工具条出现「安装为应用」按钮。
//   · 装成应用后：自绘应用图标、沉浸式黑色窗口（macOS 隐藏标题栏）、macOS 菜单栏菜单、右键菜单；
//     可选：菜单栏 / 系统托盘图标、全局快捷键 ⌥⇧M（Windows 为 Alt+Shift+M）开关音乐。
//   · 浏览器、手机、直接双击打开的本地文件里，这些都不会出现，页面照常工作。
// 只用到 "menu-bar" 与 "shortcuts" 两项权限（见页面里的 claude-artifacts-manifest），不申请“完全访问这台电脑”。

const WIN_OPTIONS = { titleBarStyle: 'hiddenInset', dragHeight: 24, backgroundColor: '#000000', minWidth: 900, minHeight: 600 };
const SHORTCUT = 'Alt+Shift+M';
const LOYEL = ['#F4F7FB', '#E8EEF6', '#CCDBEB', '#9FBDDA', '#6C9AC4', '#497DAE', '#376392', '#2E5076', '#2B4868', '#263B54'];

function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }

// 可复现的伪随机
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

function tile(ctx, S) {
  const m = S * 0.055, r = S * 0.22, w = S - 2 * m;
  ctx.beginPath();
  ctx.moveTo(m + r, m);
  ctx.arcTo(m + w, m, m + w, m + w, r);
  ctx.arcTo(m + w, m + w, m, m + w, r);
  ctx.arcTo(m, m + w, m, m, r);
  ctx.arcTo(m, m, m + w, m, r);
  ctx.closePath();
  const g = ctx.createRadialGradient(S * 0.32, S * 0.5, S * 0.05, S * 0.5, S * 0.5, S * 0.75);
  g.addColorStop(0, '#13233A');
  g.addColorStop(1, '#03060B');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(204,219,235,0.16)';
  ctx.lineWidth = S * 0.006;
  ctx.stroke();
}

function glow(ctx, x, y, r, inner, outer) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, inner);
  g.addColorStop(0.35, outer);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

// 应用图标：Loyel 渐变蓝（与用户的默认配色一致，不随页面色系变化）
export function drawAppIcon(kind, S = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  tile(ctx, S);
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  const R = rng(kind === 'neuro' ? 7 : 3);
  if (kind === 'neuro') {
    const sx = S * 0.4, sy = S * 0.54;
    const branch = (x, y, a, len, w, d) => {
      const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
      const grad = ctx.createLinearGradient(x, y, x2, y2);
      grad.addColorStop(0, LOYEL[2]); grad.addColorStop(1, LOYEL[5]);
      ctx.strokeStyle = grad; ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + Math.cos(a + 0.25) * len * 0.55, y + Math.sin(a + 0.25) * len * 0.55, x2, y2);
      ctx.stroke();
      if (d > 0) {
        const sp = 0.38 + R() * 0.2;
        branch(x2, y2, a - sp, len * (0.62 + R() * 0.1), w * 0.68, d - 1);
        branch(x2, y2, a + sp, len * (0.62 + R() * 0.1), w * 0.68, d - 1);
      } else {
        glow(ctx, x2, y2, S * 0.022, 'rgba(244,247,251,0.95)', 'rgba(159,189,218,0.5)');
      }
    };
    const prim = [-2.5, -1.85, -1.15, 0.2, 2.0, 2.65];
    for (const a of prim) branch(sx + Math.cos(a) * S * 0.06, sy + Math.sin(a) * S * 0.06, a, S * (0.13 + R() * 0.03), S * 0.022, 2);
    // 有髓轴突：向右下延伸，郎飞结为亮点
    ctx.strokeStyle = LOYEL[4]; ctx.lineWidth = S * 0.026;
    ctx.beginPath(); ctx.moveTo(sx + S * 0.07, sy + S * 0.02);
    ctx.quadraticCurveTo(S * 0.66, S * 0.6, S * 0.88, S * 0.8); ctx.stroke();
    for (let k = 1; k <= 3; k++) {
      const t = k / 4, it = 1 - t;
      const x = it * it * (sx + S * 0.07) + 2 * it * t * S * 0.66 + t * t * S * 0.88;
      const y = it * it * (sy + S * 0.02) + 2 * it * t * S * 0.6 + t * t * S * 0.8;
      glow(ctx, x, y, S * 0.03, 'rgba(244,247,251,1)', 'rgba(108,154,196,0.55)');
    }
    // 胞体 + 细胞核
    glow(ctx, sx, sy, S * 0.2, 'rgba(204,219,235,0.55)', 'rgba(73,125,174,0.25)');
    ctx.globalCompositeOperation = 'source-over';
    const sg = ctx.createRadialGradient(sx - S * 0.02, sy - S * 0.02, S * 0.01, sx, sy, S * 0.085);
    sg.addColorStop(0, LOYEL[0]); sg.addColorStop(0.6, LOYEL[3]); sg.addColorStop(1, LOYEL[5]);
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx, sy, S * 0.08, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(46,80,118,0.75)'; ctx.beginPath(); ctx.arc(sx + S * 0.01, sy + S * 0.005, S * 0.032, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = LOYEL[0]; ctx.beginPath(); ctx.arc(sx + S * 0.018, sy - S * 0.004, S * 0.01, 0, Math.PI * 2); ctx.fill();
  } else {
    const ox = S * 0.2, oy = S * 0.54;
    for (let i = 0; i < 30; i++) {
      const f = i / 29, a = -0.95 + 1.9 * f + (R() - 0.5) * 0.08;
      const ex = S * 1.02, ey = oy + Math.tan(a) * (ex - ox) * 0.62;
      const grad = ctx.createLinearGradient(ox, oy, ex, ey);
      grad.addColorStop(0, 'rgba(244,247,251,0.95)');
      grad.addColorStop(0.35, LOYEL[3]);
      grad.addColorStop(1, 'rgba(55,99,146,0.35)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = S * (0.006 + R() * 0.008);
      ctx.beginPath(); ctx.moveTo(ox, oy);
      ctx.bezierCurveTo(ox + S * 0.22, oy + (R() - 0.5) * S * 0.05, ox + S * 0.4, oy + (ey - oy) * 0.55, ex, ey);
      ctx.stroke();
    }
    glow(ctx, ox, oy, S * 0.16, 'rgba(244,247,251,1)', 'rgba(108,154,196,0.45)');
  }
  ctx.restore();
  return c.toDataURL('image/png');
}

// 菜单栏 / 托盘图标：黑色模板图（macOS 会按菜单栏颜色重绘）
function drawTrayIcon(kind) {
  const S = 36, c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  ctx.strokeStyle = '#000'; ctx.fillStyle = '#000'; ctx.lineCap = 'round'; ctx.lineWidth = 2.4;
  if (kind === 'neuro') {
    ctx.beginPath(); ctx.arc(15, 19, 5, 0, Math.PI * 2); ctx.fill();
    for (const [a, l] of [[-2.4, 10], [-1.4, 11], [2.2, 9], [0.9, 9]]) {
      const x = 15 + Math.cos(a) * 5, y = 19 + Math.sin(a) * 5, x2 = x + Math.cos(a) * l, y2 = y + Math.sin(a) * l;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x2 + Math.cos(a - 0.6) * 4, y2 + Math.sin(a - 0.6) * 4); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(20, 20); ctx.lineTo(33, 26); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(6, 18, 3.6, 0, Math.PI * 2); ctx.fill();
    for (const dy of [-13, -6.5, 0, 6.5, 13]) {
      ctx.beginPath(); ctx.moveTo(7, 18); ctx.quadraticCurveTo(18, 18, 33, 18 + dy); ctx.stroke();
    }
  }
  return c.toDataURL('image/png');
}

/**
 * api: { kind, themes, order, getTheme, setTheme, isMusicOn, toggleMusic, tour, getT, sections:[{label, href}],
 *        jump(href), otherApp:{label, url}, showTip(html), dock(element) }
 * 返回 { refresh() }：色系、音乐、巡航状态变化后调用，刷新菜单的勾选状态。
 */
export function initDesktopApp(api) {
  const ctl = { refresh() {} };
  const cl = window.claude;
  if (!cl || typeof cl.use !== 'function') return ctl;     // 本地文件 / 其他宿主：没有桌面能力
  cl.use('desktop').then((desktop) => {
    if (!desktop) return;
    if (!desktop.window) { offerInstall(desktop, api); return; }
    runInApp(desktop, api, ctl).catch((e) => console.warn('[desktop]', e));
  }).catch(() => {});
  return ctl;
}

async function offerInstall(desktop, api) {
  let st = 'unavailable';
  try { st = await desktop.install.state(); } catch (e) { return; }
  if (st !== 'available') return;
  const dock = api.dock;
  const sep = document.createElement('span');
  sep.className = 'dock-sep';
  sep.setAttribute('aria-hidden', 'true');
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'dock-install';
  b.title = '安装为桌面应用 · Install as app';
  b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v7.2M4.9 6.8 8 9.9l3.1-3.1M3 11.5v1.2c0 .5.4.8.8.8h8.4c.4 0 .8-.3.8-.8v-1.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg><span>安装为应用</span>';
  b.addEventListener('click', async () => {
    try {
      const r = await desktop.install.request();
      if (r === 'installed') {
        api.showTip('已安装为桌面应用<small>在“应用程序 › Claude Apps”或开始菜单里打开</small>');
        b.remove(); sep.remove();
      } else if (r === 'failed') {
        api.showTip('安装没有成功<small>可从标题下拉菜单的 Install as app 再试</small>');
      }
    } catch (e) {
      api.showTip('现在无法安装<small>可从标题下拉菜单的 Install as app 安装</small>');
    }
  });
  dock.insertBefore(sep, dock.querySelector('.dock-tip'));
  dock.insertBefore(b, dock.querySelector('.dock-tip'));
}

async function runInApp(desktop, api, ctl) {
  const root = document.documentElement;
  root.classList.add('is-desktop-app');
  const platform = await desktop.os.platform().catch(() => '');
  if (platform === 'darwin') root.classList.add('is-mac-app');

  const iconP = desktop.app.dock.setIcon(drawAppIcon(api.kind)).catch(() => null);
  desktop.window.setOptions(WIN_OPTIONS).catch(() => {});
  // 第一次打开时给一个合适的窗口尺寸（只移动/缩放，不会重载页面）
  if (lsGet('lumora-app-placed') !== '1') {
    desktop.window.place({ anchor: 'center', width: 1440, height: 900 })
      .then(() => lsSet('lumora-app-placed', '1')).catch(() => {});
  }

  const state = { tray: false, shortcut: false };
  const trayKey = `lumora-app-tray-${api.kind}`, keyKey = `lumora-app-shortcut-${api.kind}`;

  const themeItems = () => api.order.map((id, i) => ({
    label: `${api.themes[id].name}　${api.themes[id].en}`,
    type: 'radio',
    checked: api.getTheme() === id,
    accelerator: `CmdOrCtrl+${i + 1}`,
    click: () => api.setTheme(id),
  }));
  const playItems = (withKeys) => [
    { label: '背景音乐', type: 'checkbox', checked: api.isMusicOn(), accelerator: withKeys ? 'CmdOrCtrl+Shift+M' : undefined, click: () => api.toggleMusic() },
    { label: '自动巡航（滚轮或按键停止）', type: 'checkbox', checked: api.tour.active, accelerator: withKeys ? 'CmdOrCtrl+Shift+P' : undefined, click: () => api.tour.toggle(api.getT()) },
  ];
  const sectionItems = () => [
    { label: '回到开头', click: () => api.jump('#top') },
    ...api.sections.map((s) => ({ label: s.label, click: () => api.jump(s.href) })),
  ];
  const clean = (items) => items.map((it) => {
    const o = {};
    for (const k in it) if (it[k] !== undefined) o[k] = it[k];
    if (o.submenu) o.submenu = clean(o.submenu);
    return o;
  });

  const setTray = async (on) => {
    if (!on) {
      await desktop.tray.remove().catch(() => {});
      state.tray = false;
      return;
    }
    await desktop.tray.set({
      icon: drawTrayIcon(api.kind),
      toolTip: '色系、音乐与自动巡航',
      menu: clean([
        { label: '显示窗口', click: () => desktop.window.show().catch(() => {}) },
        { type: 'separator' },
        ...themeItems().map(({ accelerator, ...it }) => it),
        { type: 'separator' },
        ...playItems(false),
        { type: 'separator' },
        { label: api.otherApp.label, href: api.otherApp.url },
      ]),
    });
    state.tray = true;
  };

  const setShortcut = async (on) => {
    if (!on) {
      await desktop.globalShortcut.unregister(SHORTCUT).catch(() => {});
      state.shortcut = false;
      return;
    }
    const ok = await desktop.globalShortcut.register(SHORTCUT, () => api.toggleMusic());
    state.shortcut = !!ok;
    if (!ok) api.showTip('快捷键被占用<small>⌥⇧M 已被其他程序使用</small>');
  };

  const toggleFeature = async (which) => {
    const on = !state[which];
    try {
      if (which === 'tray') await setTray(on); else await setShortcut(on);
      lsSet(which === 'tray' ? trayKey : keyKey, state[which] ? '1' : '0');
      if (state[which]) api.showTip(which === 'tray' ? '已在菜单栏显示图标' : '全局快捷键已启用<small>⌥⇧M（Windows：Alt+Shift+M）开关音乐</small>');
    } catch (e) {
      const msg = String(e && e.message || e);
      api.showTip(msg.startsWith('EPERM') ? '没有获得授权<small>可在应用的 Permissions 菜单里开启</small>' : '这台电脑上不可用');
    }
    ctl.refresh();
  };

  const appMenu = () => clean([
    { role: 'editMenu' },
    { label: '色系', submenu: themeItems() },
    { label: '播放', submenu: [...playItems(true), { type: 'separator' }, ...sectionItems()] },
    { label: '视图', submenu: [{ role: 'togglefullscreen' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }] },
    {
      label: '桌面',
      submenu: [
        { label: '在菜单栏显示图标', type: 'checkbox', checked: state.tray, click: () => toggleFeature('tray') },
        { label: '全局快捷键 ⌥⇧M 开关音乐', type: 'checkbox', checked: state.shortcut, click: () => toggleFeature('shortcut') },
        { type: 'separator' },
        { label: '权限设置…', click: () => desktop.permissions.manage().catch(() => api.showTip('请从应用菜单的 Permissions 打开')) },
        { label: api.otherApp.label, href: api.otherApp.url },
      ],
    },
    { role: 'windowMenu' },
  ]);

  const trayLabel = platform === 'win32' ? '在系统托盘显示图标' : '在菜单栏显示图标';
  const keyLabel = platform === 'win32' ? '全局快捷键 Alt+Shift+M 开关音乐' : '全局快捷键 ⌥⇧M 开关音乐';
  const contextMenu = () => clean([
    { label: '色系', submenu: themeItems().map(({ accelerator, ...it }) => it) },
    ...playItems(false),
    { label: '跳到章节', submenu: sectionItems() },
    { type: 'separator' },
    { label: trayLabel, type: 'checkbox', checked: state.tray, click: () => toggleFeature('tray') },
    { label: keyLabel, type: 'checkbox', checked: state.shortcut, click: () => toggleFeature('shortcut') },
    { label: '权限设置…', click: () => desktop.permissions.manage().catch(() => api.showTip('请从应用菜单的 Permissions 打开')) },
    { type: 'separator' },
    { label: api.otherApp.label, href: api.otherApp.url },
  ]);

  let pending = 0;
  ctl.refresh = () => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      if (platform === 'darwin') desktop.Menu.setApplicationMenu(appMenu()).catch(() => {});
      if (state.tray) setTray(true).catch(() => {});
    });
  };

  document.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    desktop.Menu.popup(contextMenu()).catch(() => {});
  });

  // 应用窗口专属的「APP」按钮：Windows 没有顶部菜单栏，这是最直观的入口
  const dock = api.dock;
  const sep = document.createElement('span');
  sep.className = 'dock-sep';
  sep.setAttribute('aria-hidden', 'true');
  const appBtn = document.createElement('button');
  appBtn.type = 'button';
  appBtn.className = 'dock-app';
  appBtn.title = '应用菜单（也可在窗口任意处右键）';
  appBtn.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1.2"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1.2"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1.2"/><rect x="9" y="9" width="4.5" height="4.5" rx="1.2"/></svg><span>APP</span>';
  appBtn.addEventListener('click', () => { desktop.Menu.popup(contextMenu()).catch(() => {}); });
  dock.insertBefore(sep, dock.querySelector('.dock-tip'));
  dock.insertBefore(appBtn, dock.querySelector('.dock-tip'));

  // 每个新版本第一次以应用打开时提示一次（等右下角工具条出现后再显示）
  const ver = document.querySelector('meta[name="lumora-build"]')?.content || 'v';
  if (lsGet(`lumora-app-welcome-${api.kind}`) !== ver) {
    const icon = await iconP;
    const iconMsg = icon && icon.written ? '应用图标已更新' : '新图标会在重新安装后生效';
    const wait = () => {
      if (!dock.classList.contains('on')) { setTimeout(wait, 500); return; }
      setTimeout(() => {
        api.showTip(`桌面应用模式 · ${iconMsg}<small>点 APP 按钮或右键打开应用菜单</small>`);
        lsSet(`lumora-app-welcome-${api.kind}`, ver);
      }, 600);
    };
    wait();
  }

  // 上次开着、且仍有授权的功能自动恢复（需要询问的不在加载时弹窗）
  const perms = await desktop.permissions.state().catch(() => null);
  if (perms && perms['menu-bar'] === 'granted' && lsGet(trayKey) === '1') await setTray(true).catch(() => {});
  if (perms && perms.shortcuts === 'granted' && lsGet(keyKey) === '1') await setShortcut(true).catch(() => {});
  ctl.refresh();
}
