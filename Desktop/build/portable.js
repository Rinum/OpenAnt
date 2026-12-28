/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * electron-builder has no setting for the script of a portable program. So ours is
 * put in the place of its own before it packs. When a new version of
 * electron-builder has another one, look at what changed and correct THEIRS.
 */
'use strict';

const fs = require('fs'), path = require('path'), crypto = require('crypto');

const THEIRS = '80fa75cf8cb68f4999eb92afc9f37f8e5b605cb1c3a077821bbc350a9b907a48';

exports.default = async function(){
	const place = path.join(path.dirname(require.resolve('app-builder-lib/package.json')), 'templates', 'nsis', 'portable.nsi');
	const ours = fs.readFileSync(path.join(__dirname, 'portable.nsi'), 'utf8').replace(/\r\n/g, '\n'), now = fs.readFileSync(place, 'utf8').replace(/\r\n/g, '\n');
	if(now === ours) return;
	const hash = crypto.createHash('sha256').update(now).digest('hex');
	if(hash !== THEIRS && !now.includes('This file is part of Open Ant')) throw new Error('electron-builder has a new portable.nsi: ' + hash + '. See build/portable.js.');
	fs.writeFileSync(place, ours);
};
