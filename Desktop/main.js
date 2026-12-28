/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * The desktop app: a window that shows the game. The game is the same as on the
 * web and runs in the sandbox of the browser, without access to the computer.
 */
'use strict';

const {app, BrowserWindow, Menu, ipcMain, net, protocol, session, shell} = require('electron');
const fs = require('fs'), path = require('path'), {Updates} = require('./updates.js'), SHELL = require('./package.json').shell;

const SITE = !app.isPackaged && process.env.OPENANT_SITE || 'https://rinum.github.io/OpenAnt/';
const RELEASES = 'https://github.com/Rinum/OpenAnt/releases/latest';
const HOME = 'openant://game/';
const FIRST_CHECK = 5000, CHECK = 4 * 60 * 60 * 1000;	//milliseconds
const START_TIME = 30000;		//a game that has not started by then never will
const TYPES = {html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json',
	png: 'image/png', gif: 'image/gif', jpg: 'image/jpeg', ico: 'image/x-icon', ogg: 'audio/ogg', mp3: 'audio/mpeg', wav: 'audio/wav'};
//no scripts but those of the game
const RULES = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; " +
	"worker-src blob:; connect-src 'self' https: wss:; object-src 'none'; base-uri 'none'; form-action 'none'";

//--smoke=file: start, play a few seconds, write down how it went and stop. For the
//computers that build the app
const smoke = (process.argv.find(arg => arg.startsWith('--smoke=')) || '').slice(8);

//milliseconds since the program was started
const age = () => Math.round(Date.now() - process.getCreationTime()), times = {};

let win = null, updates = null, settings = {automatic: true}, status = 'idle', newer_app = false, timer = null, crashes = 0;

if(!app.isPackaged && process.env.OPENANT_DATA) app.setPath('userData', process.env.OPENANT_DATA);
else if(smoke) app.setPath('userData', path.join(app.getPath('temp'), 'openant-smoke-' + process.pid));
protocol.registerSchemesAsPrivileged([{scheme: 'openant', privileges: {standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true}}]);

if(!smoke && !app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(start).catch(error => { console.error(error); app.exit(1); });

app.on('second-instance', () => {
	if(!win) return;
	if(win.isMinimized()) win.restore();
	win.focus();
});
app.on('window-all-closed', () => app.quit());

function settingsFile(){ return path.join(app.getPath('userData'), 'settings.json'); }

function keepSettings(){
	try { fs.writeFileSync(settingsFile(), JSON.stringify(settings)); } catch(e){}
}

function start(){
	try { settings = Object.assign(settings, JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))); } catch(e){}
	updates = new Updates({
		bundled: path.join(__dirname, 'game'), store: path.join(app.getPath('userData'), 'game'),
		site: SITE, shell: SHELL, fetch: (url, options) => net.fetch(url, options)
	});
	protocol.handle('openant', serve);
	const allowed = what => what === 'clipboard-sanitized-write' || what === 'fullscreen';
	session.defaultSession.setPermissionRequestHandler((page, what, answer) => answer(allowed(what)));
	session.defaultSession.setPermissionCheckHandler((page, what) => allowed(what));
	//a Mac needs a menu for copy, paste and quit. Elsewhere it is only in the way
	Menu.setApplicationMenu(process.platform !== 'darwin' ? null : Menu.buildFromTemplate([{role: 'appMenu'}, {role: 'editMenu'}, {role: 'windowMenu'}]));
	open();
	if(smoke) return tryOut();
	setTimeout(() => { if(settings.automatic) check(false); }, FIRST_CHECK);
	setInterval(() => { if(settings.automatic) check(false); }, CHECK);
}

//The files of the game, and no others.
async function serve(request){
	const url = new URL(request.url), game = updates.current, missing = () => new Response('Not found', {status: 404});
	let name, bytes;
	try { name = decodeURIComponent(url.pathname).slice(1) || 'index.html'; } catch(e){ return missing(); }
	if(url.host !== 'game' || request.method !== 'GET' || !Object.prototype.hasOwnProperty.call(game.info.files, name))
		return missing();
	try { bytes = await fs.promises.readFile(path.join(game.folder, name)); } catch(e){ return missing(); }
	const headers = {
		'Content-Type': TYPES[name.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store',
		'Content-Security-Policy': RULES, 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes'
	};
	//music asks for parts
	const part = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('Range') || '');
	if(part && Number(part[1]) < bytes.length){
		const from = Number(part[1]), to = Math.min(bytes.length - 1, part[2] ? Number(part[2]) : Infinity);
		headers['Content-Range'] = 'bytes ' + from + '-' + to + '/' + bytes.length;
		return new Response(bytes.subarray(from, to + 1), {status: 206, headers});
	}
	return new Response(bytes, {headers});
}

function open(){
	const size = settings.size || {width: 1200, height: 800};
	win = new BrowserWindow({
		width: size.width, height: size.height, minWidth: 360, minHeight: 400, show: false, title: 'OpenAnt', backgroundColor: '#1b120b',
		icon: process.platform === 'linux' ? path.join(__dirname, 'game', 'images', 'icon.png') : undefined,
		webPreferences: {
			preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false,
			backgroundThrottling: false		//friends go on playing while the window is behind others
		}
	});
	//at once, in the color of the page: who has clicked sees that something happens
	if(!process.env.OPENANT_HIDDEN){
		if(settings.maximized && !smoke) win.maximize();
		else win.show();
	}
	times.window = age();
	win.on('close', () => {
		if(smoke) return;
		const box = win.getNormalBounds();
		settings.maximized = win.isMaximized();
		settings.size = {width: box.width, height: box.height};
		keepSettings();
	});
	win.on('closed', () => { win = null; });
	//links go to the real browser
	const outside = url => { if(/^https:\/\//.test(url)) shell.openExternal(url); };
	win.webContents.setWindowOpenHandler(({url}) => { outside(url); return {action: 'deny'}; });
	win.webContents.on('will-navigate', event => {
		if(event.url.startsWith(HOME)) return;
		event.preventDefault();
		outside(event.url);
	});
	win.webContents.on('before-input-event', (event, input) => {
		if(input.type !== 'keyDown' || input.isAutoRepeat) return;
		if(input.key === 'F11' || input.alt && input.key === 'Enter'){
			event.preventDefault();
			fullScreen();
		}
	});
	win.webContents.on('render-process-gone', (event, details) => {
		if(details.reason !== 'clean-exit' && ++crashes < 5) notStarted();
	});
	load();
}

function fullScreen(){
	if(win) win.setFullScreen(!win.isFullScreen());
}

function load(){
	clearTimeout(timer);
	if(!updates.proven) timer = setTimeout(notStarted, START_TIME);
	win.loadURL(HOME + 'index.html').catch(error => console.error('Not loaded: ' + error.message));
}

//An update that does not work must not take the game away.
function notStarted(){
	clearTimeout(timer);
	if(!win) return;
	if(!updates.proven){
		console.error('Version ' + updates.current.info.name + ' does not start. Going back.');
		updates.giveUp();
		status = 'idle';
	}
	load();
}

/*
 * Updates
 */

function state(){
	const about = game => game && {name: game.info.name, date: game.info.date};
	return {version: app.getVersion(), game: about(updates.current), next: about(updates.next), status, newer_app, automatic: settings.automatic};
}

function tell(){
	if(win) win.webContents.send('changed', state());
}

//asked: by the player, who wants to know when it does not work
async function check(asked){
	if(status === 'checking') return;
	const before = status;
	status = 'checking';
	tell();
	try {
		const found = await updates.check();
		status = found.what;
		newer_app = found.app;
	} catch(error){
		console.error('No update: ' + error.message);
		status = updates.next ? 'ready' : asked ? 'failed' : before;
	}
	tell();
}

//only our own page may ask
function ours(event){ return !!event.senderFrame && event.senderFrame.url.startsWith(HOME); }
function on(what, work){
	ipcMain.on(what, (event, value) => { if(ours(event)) work(value); });
}
ipcMain.handle('state', event => ours(event) ? state() : null);
on('started', () => {
	clearTimeout(timer);
	updates.started();
});
on('check', () => { check(true); });
on('restart', () => {
	if(!updates.next) return;
	updates.restart();
	status = 'newest';
	load();
});
on('automatic', value => {
	settings.automatic = value === true;
	keepSettings();
	tell();
});
on('full screen', fullScreen);
on('get app', () => { shell.openExternal(RELEASES); });

/*
 * Trying it out
 */

function tryOut(){
	const errors = [];
	function end(ok, more){
		ok = ok && !errors.length;
		fs.writeFileSync(smoke, JSON.stringify(Object.assign({ok, errors, platform: process.platform, version: app.getVersion(), game: updates.current.info.name, times}, more)));
		app.exit(ok ? 0 : 1);
	}
	win.webContents.on('console-message', event => { if(event.level === 'error') errors.push(event.message); });
	setTimeout(() => end(false, {why: 'too slow'}), 90000);
	win.webContents.once('dom-ready', () => { times.page = age(); });
	on('started', () => { times.menu = age(); });
	on('started', () => setTimeout(async () => {
		try {
			await win.webContents.executeJavaScript("document.getElementById('play').click()");
			await new Promise(done => setTimeout(done, 4000));
			await win.webContents.executeJavaScript("new Promise(function(done){OpenAnt.game.needPeer(done)})");
			const found = await win.webContents.executeJavaScript("(function(){var g=OpenAnt.game;return {ticks: g.sim.now, ants: g.sim.ants.length, " +
				"you: !!g.view.now.you, online: typeof Peer === 'function' && typeof RTCPeerConnection === 'function'}})()");
			end(found.ticks > 20 && found.ants > 10 && found.you && found.online, found);
		} catch(error){
			end(false, {why: String(error)});
		}
	}, 500));
}
