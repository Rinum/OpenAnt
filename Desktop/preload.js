/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * What the page of the game may ask of the app, and nothing else. The page finds
 * it as window.OpenAntApp, see Server/js/app.js. Older games have to go on
 * working with it: only add to this.
 */
'use strict';

const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('OpenAntApp', {
	site: 'https://rinum.github.io/OpenAnt/',	//for links to friends
	state: () => ipcRenderer.invoke('state'),
	changed: work => { ipcRenderer.on('changed', (event, state) => work(state)); },
	started: () => ipcRenderer.send('started'),
	check: () => ipcRenderer.send('check'),
	restart: () => ipcRenderer.send('restart'),
	automatic: on => ipcRenderer.send('automatic', !!on),
	fullScreen: () => ipcRenderer.send('full screen'),
	getApp: () => ipcRenderer.send('get app')
});
