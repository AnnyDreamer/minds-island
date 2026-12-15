const { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, screen, protocol, net, globalShortcut } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

app.setName('心灵岛屿');
const data = process.env.MIND_TEST_DIR || path.join(app.getPath('appData'), 'MindIslandsDesktop');
app.setPath('userData', data);
const settings = path.join(data, 'companion.json');
const root = path.resolve(__dirname, '../dist-desktop');
const origin = 'islands://app';
protocol.registerSchemesAsPrivileged([{ scheme: 'islands', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true,
} }]);

let widget, world, tray, menu, timer;
let choices = [], passthrough = false;
let state = { id: 'christmas', width: 300, pinned: true };
try { Object.assign(state, JSON.parse(fs.readFileSync(settings, 'utf8'))); }
catch (error) { if (error.code !== 'ENOENT') console.warn(error.message); }
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => fs.writeFile(settings, JSON.stringify(state), err => {
    if (err) console.warn(err.message);
  }), 200);
}

function bounds(width, x, y) {
  const height = Math.round(width * 1.15);
  const positioned = Number.isFinite(x) && Number.isFinite(y);
  const display = positioned ? screen.getDisplayMatching({ x, y, width, height }) : screen.getPrimaryDisplay();
  const area = display.workArea;
  const right = area.x + area.width - width, bottom = area.y + area.height - height;
  return { width, height,
    x: Math.max(area.x, Math.min(right, positioned ? x : right - 24)),
    y: Math.max(area.y, Math.min(bottom, positioned ? y : bottom - 16)),
  };
}
function place(width, x, y) {
  const rect = bounds(width, x, y);
  widget.setBounds(rect);
  Object.assign(state, { width, x: rect.x, y: rect.y });
  save();
}
function openWorld() {
  if (!world) {
    world = new BrowserWindow({ width: 1160, height: 800, backgroundColor: '#080c19', show: false });
    world.once('ready-to-show', () => world?.show());
    world.on('closed', () => { world = null; });
    world.loadURL(`${origin}/index.html`);
  } else {
    if (world.isMinimized()) world.restore();
    world.show();
  }
}
function choose(id) {
  state.id = id;
  widget.webContents.send('island:select', id);
  save();
}
function refreshMenu() {
  menu = Menu.buildFromTemplate([
    { label: '进入心灵世界', click: openWorld },
    { label: '切换陪伴岛屿', submenu: choices.map(({ id, name }) => ({
      label: name, type: 'radio', checked: id === state.id, click: () => choose(id),
    })) },
    { label: '大小', submenu: [220, 300, 400].map((width, i) => ({
      label: ['迷你', '标准', '大号'][i], type: 'radio', checked: width === state.width,
      click: () => place(width, ...widget.getPosition()),
    })) },
    { type: 'separator' },
    { label: '始终置顶', type: 'checkbox', checked: state.pinned, click: item => {
      state.pinned = item.checked;
      widget.setAlwaysOnTop(state.pinned, 'floating');
      save();
    } },
    { label: '鼠标穿透（⌘⇧I 切换）', type: 'checkbox', checked: passthrough, click: item => {
      passthrough = item.checked;
      widget.setIgnoreMouseEvents(passthrough, { forward: true });
    } },
    { label: '回到屏幕右下角', click: () => place(state.width) },
    { label: widget.isVisible() ? '隐藏小岛' : '显示小岛', click: () => {
      if (widget.isVisible()) widget.hide(); else widget.showInactive();
      refreshMenu();
    } },
    { type: 'separator' },
    { label: '退出心灵岛屿', click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' }, { label: '陪伴小岛', submenu: menu },
  ]));
}
function togglePassthrough() {
  passthrough = !passthrough;
  widget?.setIgnoreMouseEvents(passthrough, { forward: true });
  if (widget && !passthrough) widget.showInactive();
  refreshMenu();
}

function start() {
  // 两个窗口共用稳定的本地来源，不需要启动 HTTP 服务。
  protocol.handle('islands', request => {
    const url = new URL(request.url);
    const file = url.pathname.slice(1);
    if (url.host !== 'app' || !/^(index\.html|desktop\/island\.html|assets\/[\w.-]+\.(js|css))$/.test(file)) {
      return new Response(null, { status: 404 });
    }
    return net.fetch(pathToFileURL(path.join(root, file)).href);
  });
  app.on('web-contents-created', (_, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', e => e.preventDefault());
  });
  widget = new BrowserWindow({
    ...bounds(state.width, state.x, state.y), show: false, transparent: true, frame: false,
    resizable: false, hasShadow: false, maximizable: false, fullscreenable: false,
    backgroundColor: '#00000000', skipTaskbar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true },
  });
  widget.setAlwaysOnTop(state.pinned, 'floating');
  widget.setVisibleOnAllWorkspaces(true);
  widget.on('closed', () => app.quit());
  globalShortcut.register('CommandOrControl+Shift+I', togglePassthrough);
  screen.on('display-removed', () => place(state.width, ...widget.getPosition()));
  tray = new Tray(nativeImage.createEmpty());
  tray.setTitle('🏝️');
  tray.setToolTip('心灵岛屿');
  function listen(name, callback) {
    ipcMain.on(`island:${name}`, (event, ...args) => {
      if (event.sender === widget.webContents && event.senderFrame === widget.webContents.mainFrame) callback(...args);
    });
  }
  let firstLoad = true;
  listen('ready', list => {
    choices = [{ id: 'christmas', name: '🎄 圣诞岛' }, ...list];
    choose(choices.some(d => d.id === state.id) ? state.id : 'christmas');
    if (firstLoad) widget.showInactive();
    firstLoad = false;
    refreshMenu();
  });
  listen('open', openWorld);
  listen('menu', () => menu.popup({ window: widget }));
  listen('toggle-passthrough', togglePassthrough);
  listen('move', (x, y) => {
    if (Number.isSafeInteger(x) && Number.isSafeInteger(y)) place(state.width, x, y);
  });
  widget.loadURL(`${origin}/desktop/island.html`);
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { widget?.showInactive(); if (tray) refreshMenu(); });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.whenReady().then(start);
}
