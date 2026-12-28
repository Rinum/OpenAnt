/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * Writes version.json, which tells the desktop app what the newest game is.
 *
 *	node version.js bundle			copies the game from ../Server to the folder game, for the app
 *	node version.js <folder>		for the website: the folder that is going to be published
 */
'use strict';

const fs = require('fs'), path = require('path'), cp = require('child_process'), {examine, print, FORMAT} = require('./updates.js');

const GAME = ['index.html', 'favicon.ico', 'css', 'images', 'js', 'music', 'sounds'];
const NEEDS = 1;		//the oldest app that can run this game: "shell" in its package.json
const server = path.join(__dirname, '..', 'Server');

const git = (...args) => cp.execFileSync('git', args, {cwd: server, encoding: 'utf8'}).trim();

const what = process.argv[2];
if(!what) throw new Error('Say "bundle", or which folder is going to be published.');
const bundle = what === 'bundle', folder = bundle ? path.join(__dirname, 'game') : path.resolve(what);

if(bundle){
	fs.rmSync(folder, {recursive: true, force: true});
	for(const name of GAME) fs.cpSync(path.join(server, name), path.join(folder, name), {recursive: true});
}

//When the game was last changed. What is not committed yet is newer than everything
const [name, date] = git('log', '-1', '--abbrev=7', '--format=%h %ct', '--', ...GAME).split(' ');
const changed = bundle && git('status', '--porcelain', '--', ...GAME) !== '';

const files = {};
GAME.forEach(function add(name){
	const place = path.join(folder, name);
	if(fs.statSync(place).isDirectory()) return fs.readdirSync(place).sort().forEach(inside => add(name + '/' + inside));
	const bytes = fs.readFileSync(place);
	files[name] = [bytes.length, print(bytes)];
});

const info = examine({
	format: FORMAT,
	name: changed ? 'trial' : name,
	date: changed ? Math.floor(Date.now() / 1000) : Number(date),
	needs: NEEDS,
	app: require('./package.json').shell,		//the newest app there is
	files
});
fs.writeFileSync(path.join(folder, 'version.json'), JSON.stringify(info));
console.log('Version ' + info.name + ' of ' + new Date(info.date * 1000).toISOString().slice(0, 16) + ', ' + Object.keys(files).length + ' files.');
