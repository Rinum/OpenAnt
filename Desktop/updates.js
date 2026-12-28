/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * Keeps the game in the desktop app up to date. The app around the game hardly
 * ever changes, so only the game's files are fetched, from the website. There,
 * version.json says which version it is, with the size and fingerprint of every
 * file. A new version gets a folder of its own, and is used the next time the
 * page is loaded. If it does not start, the app goes back to the one before.
 *
 * No Electron in here, so that it can be tested with Node.js alone.
 */
'use strict';

const fs = require('fs'), path = require('path'), crypto = require('crypto');

const FORMAT = 1;
const MOST_FILES = 1000, MOST_BYTES = 60e6;
const PATIENCE = 30000;		//milliseconds for one file

const print = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

//These come from outside and become names of files here.
const NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*(\/[A-Za-z0-9_][A-Za-z0-9_.-]*)*$/;
const VERSION = /^[a-z0-9]{4,20}$/;

//Throws unless it is a complete list that is safe to follow.
function examine(info){
	const files = info && info.files, names = files ? Object.keys(files) : [];
	if(!info || info.format !== FORMAT || !Number.isSafeInteger(info.date) || !VERSION.test(info.name) || !Number.isSafeInteger(info.needs))
		throw new Error('This is not a version of the game.');
	if(!names.includes('index.html') || names.length > MOST_FILES)
		throw new Error('The list of files is not right.');
	let sum = 0;
	for(const name of names){
		const [size, hash] = files[name];
		if(!NAME.test(name) || name.length > 150 || name === 'version.json' || !Number.isSafeInteger(size) || size < 0 || !/^[0-9a-f]{64}$/.test(hash))
			throw new Error('The list of files is not right.');
		sum += size;
	}
	if(sum > MOST_BYTES) throw new Error('The new version is too large.');
	return info;
}

class Updates {
	//bundled: the folder with the game that came with the app. store: a folder of
	//our own for newer ones. site: where the game is on the web. shell: the
	//version of the app around the game, a whole number
	constructor(options){
		this.bundled = options.bundled;
		this.store = options.store;
		this.shell = options.shell;
		this.site = options.site.replace(/\/*$/, '/');
		this.fetch = options.fetch || fetch;
		this.busy = null;
		this.next = null;		//a newer game that is ready to be used
		this.state = this.readState();
		this.current = this.choose();
		this.clean();
	}

	//use: the newest game in the store. proven: it has started before. before: the
	//one to go back to, or '' for the one that came with the app. bad: never again
	readState(){
		try {
			const state = JSON.parse(fs.readFileSync(path.join(this.store, 'state.json'), 'utf8'));
			return {use: String(state.use || ''), proven: !!state.proven, before: String(state.before || ''), bad: String(state.bad || '')};
		} catch(e){
			return {use: '', proven: false, before: '', bad: ''};
		}
	}

	writeState(){
		fs.mkdirSync(this.store, {recursive: true});
		const file = path.join(this.store, 'state.json');
		fs.writeFileSync(file + '.new', JSON.stringify(this.state));
		fs.renameSync(file + '.new', file);
	}

	//A game in a folder, or null. checked: all of its files have to be as they should.
	open(folder, checked){
		try {
			const info = examine(JSON.parse(fs.readFileSync(path.join(folder, 'version.json'), 'utf8')));
			if(checked)
				for(const name of Object.keys(info.files))
					if(print(fs.readFileSync(path.join(folder, name))) !== info.files[name][1]) return null;
			return {folder, info};
		} catch(e){
			return null;
		}
	}

	//The newest game here that works. A new download of the app can have a newer one than the store.
	choose(){
		const own = this.open(this.bundled, false);
		if(!own) throw new Error('The game is missing in the app.');
		for(const name of [this.state.use, this.state.before]){
			const game = VERSION.test(name) && name !== this.state.bad ? this.open(path.join(this.store, name), true) : null;
			if(game && game.info.date > own.info.date && game.info.needs <= this.shell) return game;
		}
		return own;
	}

	//Everything in the store that is no longer needed goes, also what was left half done.
	clean(){
		let names = [];
		try { names = fs.readdirSync(this.store); } catch(e){}
		const keep = ['state.json', this.state.use, this.state.before, this.current.info.name];
		for(const name of names)
			if(!keep.includes(name))
				try { fs.rmSync(path.join(this.store, name), {recursive: true, force: true}); } catch(e){}
	}

	async get(name, most){
		const answer = await this.fetch(this.site + name, {cache: 'no-store', signal: AbortSignal.timeout(PATIENCE)});
		if(!answer.ok) throw new Error('The website answered ' + answer.status + '.');
		const bytes = Buffer.from(await answer.arrayBuffer());
		if(bytes.length > most) throw new Error('The answer is too large.');
		return bytes;
	}

	//Looks for a newer game and fetches it. Returns what there is: 'newest', or
	//'ready' when a newer game waits; and in app, whether the app itself has a newer
	//version. Throws when the website can not be reached or sends something wrong.
	check(){
		if(!this.busy) this.busy = this.look().finally(() => { this.busy = null; });
		return this.busy;
	}

	async look(){
		const info = examine(JSON.parse((await this.get('version.json?' + Date.now(), 1e6)).toString('utf8')));
		const app = info.app > this.shell, latest = this.next || this.current;
		if(info.needs > this.shell || info.name === this.state.bad || info.date <= latest.info.date)
			return {what: this.next ? 'ready' : 'newest', app};
		await this.download(info);
		return {what: 'ready', app};
	}

	async download(info){
		const folder = path.join(this.store, 'new'), latest = this.current, names = Object.keys(info.files);
		fs.rmSync(folder, {recursive: true, force: true});
		const one = async name => {
			const [size, hash] = info.files[name], had = latest.info.files[name];
			let bytes = null;
			if(had && had[1] === hash)
				bytes = await fs.promises.readFile(path.join(latest.folder, name)).catch(() => null);
			if(!bytes || print(bytes) !== hash)
				bytes = await this.get(name + '?' + hash.slice(0, 12), size);
			//also when the website is just being changed: another time, then
			if(bytes.length !== size || print(bytes) !== hash) throw new Error(name + ' did not arrive as it should.');
			await fs.promises.mkdir(path.dirname(path.join(folder, name)), {recursive: true});
			await fs.promises.writeFile(path.join(folder, name), bytes);
		};
		const worker = async () => { while(names.length) await one(names.pop()); };
		await Promise.all([worker(), worker(), worker(), worker()]);
		await fs.promises.writeFile(path.join(folder, 'version.json'), JSON.stringify(info));
		const place = path.join(this.store, info.name);
		fs.rmSync(place, {recursive: true, force: true});
		fs.renameSync(folder, place);
		const game = this.open(place, true);
		if(!game) throw new Error('The new version could not be stored.');
		this.next = game;
		//from now on, also when the app is closed and started again
		this.state = {use: info.name, proven: false, before: this.current.folder === this.bundled ? '' : this.current.info.name, bad: this.state.bad};
		this.writeState();
		this.clean();
	}

	//Use the game that waits. The page has to be loaded again after this.
	restart(){
		if(this.next) this.current = this.next;
		this.next = null;
	}

	//whether the game that runs has started before
	get proven(){
		return this.current.folder === this.bundled || this.current.info.name !== this.state.use || this.state.proven;
	}

	//The game has started.
	started(){
		if(this.proven) return;
		this.state.proven = true;
		this.writeState();
	}

	//The game did not start: go back to the one before, and never use this one again.
	giveUp(){
		if(this.proven) return;
		this.state = {use: this.state.before, proven: true, before: '', bad: this.current.info.name};
		this.next = null;
		this.writeState();
		this.current = this.choose();
		this.clean();
	}
}

module.exports = {Updates, examine, print, FORMAT};
