/*
 * Tests of the updates of the desktop app, against a small website on this computer.
 *
 *	node test/updates.js
 */
'use strict';

const assert = require('assert'), fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const {Updates, examine, print} = require('../updates.js');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openant-updates-'));
let web = {}, asked = [], count = 0, broken = () => null;

const server = http.createServer((request, answer) => {
	const name = request.url.split('?')[0].slice(1), other = broken(name);
	asked.push(name);
	const bytes = other !== null ? other : web[name];
	if(bytes === undefined){ answer.statusCode = 404; return answer.end(); }
	if(bytes === 'cut'){ answer.writeHead(200, {'Content-Length': 100}); answer.write('half'); return setTimeout(() => answer.destroy(), 20); }
	answer.end(bytes);
});

function version(name, date, files, more){
	const info = Object.assign({format: 1, name, date, needs: 1, app: 1, files: {}}, more);
	for(const file in files) info.files[file] = [Buffer.byteLength(files[file]), print(files[file])];
	return info;
}
const ONE = {'index.html': 'one', 'js/a.js': 'same', 'js/b.js': 'old', 'gone.txt': 'x'};
const TWO = {'index.html': 'two', 'js/a.js': 'same', 'js/b.js': 'new', 'css/new/c.css': 'more'};

function publish(name, date, files, more){
	web = Object.assign({}, files, {'version.json': JSON.stringify(version(name, date, files, more))});
}
//a new computer with an app that has version one
function install(){
	const folder = path.join(root, String(++count)), bundled = path.join(folder, 'app');
	pack(bundled, 'aaaaaaa', 100, ONE);
	return {bundled, store: path.join(folder, 'store'), shell: 1, site: 'http://127.0.0.1:' + server.address().port};
}
function pack(folder, name, date, files){
	for(const file in files){
		fs.mkdirSync(path.dirname(path.join(folder, file)), {recursive: true});
		fs.writeFileSync(path.join(folder, file), files[file]);
	}
	fs.writeFileSync(path.join(folder, 'version.json'), JSON.stringify(version(name, date, files)));
}
const read = (updates, file) => fs.readFileSync(path.join(updates.current.folder, file), 'utf8');

const tests = {
	async 'a newer version is fetched, only what changed, and used after a restart'(){
		const place = install(), updates = new Updates(place);
		publish('bbbbbbb', 200, TWO);
		assert.deepStrictEqual(await updates.check(), {what: 'ready', app: false});
		assert.deepStrictEqual(asked.sort(), ['css/new/c.css', 'index.html', 'js/b.js', 'version.json']);
		assert.strictEqual(read(updates, 'index.html'), 'one', 'not before the restart');
		assert.strictEqual((await updates.check()).what, 'ready');
		updates.restart();
		assert(read(updates, 'index.html') === 'two' && read(updates, 'js/a.js') === 'same' && !updates.proven);
		assert(!fs.existsSync(path.join(updates.current.folder, 'gone.txt')));
		updates.started();
		assert.strictEqual((await updates.check()).what, 'newest');
		//and it is still there the next day, without the website
		const later = new Updates(Object.assign({}, place, {site: 'http://127.0.0.1:1/'}));
		assert(read(later, 'index.html') === 'two' && later.proven);
	},
	async 'closing the app is as good as a restart'(){
		const place = install();
		publish('bbbbbbb', 200, TWO);
		await new Updates(place).check();
		const later = new Updates(place);
		assert(read(later, 'index.html') === 'two' && !later.proven);
	},
	async 'the same or an older version is left alone'(){
		const updates = new Updates(install());
		publish('aaaaaaa', 100, ONE);
		assert.strictEqual((await updates.check()).what, 'newest');
		publish('0000000', 50, TWO);
		assert.strictEqual((await updates.check()).what, 'newest');
		assert.deepStrictEqual(asked, ['version.json', 'version.json']);
	},
	async 'nothing changes when something goes wrong, and later it works'(){
		const place = install(), updates = new Updates(place);
		publish('bbbbbbb', 200, TWO);
		const ways = [name => name === 'js/b.js' ? 'bad' : null, name => name === 'js/b.js' ? 'much too long' : null, name => name === 'js/b.js' ? 'cut' : null,
			name => name === 'version.json' ? '<html>' : null, name => name === 'version.json' ? 'cut' : null, name => name === 'version.json' ? '{"format":1}' : null];
		for(broken of ways){
			await assert.rejects(updates.check());
			assert(!updates.next && read(updates, 'index.html') === 'one' && new Updates(place).current.folder === place.bundled);
		}
		broken = () => null;
		delete web['js/b.js'];
		await assert.rejects(updates.check());
		publish('bbbbbbb', 200, TWO);
		assert.strictEqual((await updates.check()).what, 'ready');
		await assert.rejects(new Updates(Object.assign({}, install(), {site: 'http://127.0.0.1:1/'})).check(), 'offline');
	},
	'only names of files inside the folder are taken'(){
		for(const name of ['../a.js', '/a.js', 'js/../../a.js', 'C:/a.js', 'js\\a.js', 'js//a.js', 'js/.hidden', '', 'a.js:b', 'version.json', '%2e%2e/a']){
			const info = version('bbbbbbb', 200, TWO);
			info.files[name] = [1, print('x')];
			assert.throws(() => examine(info), undefined, name);
		}
		const other = [{name: '../..'}, {name: 'new'}, {date: 'x'}, {format: 2}, {needs: undefined}, {files: {}}, {files: {'index.html': [7e7, print('x')]}}, {files: {'index.html': [1, 'x']}}];
		for(const change of other) assert.throws(() => examine(Object.assign(version('bbbbbbb', 200, TWO), change)), undefined, JSON.stringify(change));
		examine(version('bbbbbbb', 200, TWO));
	},
	async 'a version that does not start is given up for the one before'(){
		const place = install(), THREE = Object.assign({}, TWO, {'index.html': 'three'}), FOUR = Object.assign({}, TWO, {'index.html': 'four'});
		let updates = new Updates(place);
		publish('bbbbbbb', 200, TWO);
		await updates.check();
		updates.restart();
		updates.started();
		publish('ccccccc', 300, THREE);
		await updates.check();
		updates.restart();
		assert(read(updates, 'index.html') === 'three' && !updates.proven);
		updates.giveUp();
		assert(read(updates, 'index.html') === 'two' && updates.proven);
		assert.strictEqual((await updates.check()).what, 'newest', 'not the bad one again');
		updates = new Updates(place);
		assert.strictEqual(read(updates, 'index.html'), 'two');
		updates.giveUp();		//this one works: nothing happens
		assert.strictEqual(read(updates, 'index.html'), 'two');
		publish('ddddddd', 400, FOUR);
		assert.strictEqual((await updates.check()).what, 'ready');
		//the first update ever can be the bad one, too
		const second = new Updates(install());
		await second.check();
		second.restart();
		second.giveUp();
		assert.strictEqual(read(second, 'index.html'), 'one');
	},
	async 'a damaged version is not used'(){
		const place = install();
		publish('bbbbbbb', 200, TWO);
		await new Updates(place).check();
		fs.writeFileSync(path.join(place.store, 'bbbbbbb', 'js', 'b.js'), 'damaged');
		const updates = new Updates(place);
		assert.strictEqual(read(updates, 'index.html'), 'one');
		assert.strictEqual((await updates.check()).what, 'ready', 'and fetched again');
		for(const text of ['', '{', '[]', '{"use":"../app"}']){
			fs.writeFileSync(path.join(place.store, 'state.json'), text);
			assert.strictEqual(read(new Updates(place), 'index.html'), 'one');
		}
	},
	async 'a new download of the app can be newer than the last update'(){
		const place = install();
		publish('bbbbbbb', 200, TWO);
		await new Updates(place).check();
		pack(place.bundled, 'eeeeeee', 300, Object.assign({}, ONE, {'index.html': 'five'}));
		assert.strictEqual(read(new Updates(place), 'index.html'), 'five');
	},
	async 'a game that needs a newer app is not fetched, but the app is announced'(){
		const updates = new Updates(install());
		publish('bbbbbbb', 200, TWO, {needs: 2, app: 2});
		assert.deepStrictEqual(await updates.check(), {what: 'newest', app: true});
		publish('bbbbbbb', 200, TWO, {needs: 1, app: 2});
		assert.deepStrictEqual(await updates.check(), {what: 'ready', app: true});
	},
	async 'old versions do not pile up'(){
		const place = install(), updates = new Updates(place);
		for(let i = 1; i < 8; i++){
			publish('version' + i, 200 + i, Object.assign({}, TWO, {'index.html': 'number ' + i}));
			await updates.check();
			if(i % 3){ updates.restart(); updates.started(); }
		}
		assert(fs.readdirSync(place.store).length <= 4, fs.readdirSync(place.store).join(' '));
		assert.strictEqual(read(new Updates(place), 'index.html'), 'number 7');
	},
	async 'two checks at a time are one'(){
		const updates = new Updates(install());
		publish('bbbbbbb', 200, TWO);
		const found = await Promise.all([updates.check(), updates.check()]);
		assert(found[0] === found[1] && asked.filter(name => name === 'version.json').length === 1);
	}
};

server.listen(0, '127.0.0.1', async () => {
	let failed = 0;
	for(const name in tests){
		asked = [];
		broken = () => null;
		try {
			await tests[name]();
			console.log('ok      ' + name);
		} catch(error){
			failed++;
			console.log('FAILED  ' + name + '\n' + error.stack);
		}
	}
	server.close();
	server.closeAllConnections();
	fs.rmSync(root, {recursive: true, force: true});
	console.log(failed ? failed + ' failed' : 'all passed');
	process.exitCode = failed ? 1 : 0;
});
