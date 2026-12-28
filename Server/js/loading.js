/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * The first program to run. It fetches the pictures while the browser is still
 * fetching the other programs, and shows how far everything is. The bar only
 * counts what is done: files that have arrived, and steps of getting ready.
 */
var Loading = (function(){

var FILES = {
	black: 'images/ants/blackant.png',
	yellow: 'images/ants/yellowant.png',
	nest: 'images/nest.png',
	dirt: 'images/underground/underground1.png',
	tunnel: 'images/underground/underground2.png',
	spider: 'images/spider_head.png'
};
var i;
//in the order of the terrain numbers in Sim.js
for(i = 1; i <= 6; i++) FILES['t' + (i - 1)] = 'images/ground/ground' + i + '.png';
for(i = 1; i <= 3; i++) FILES['t' + (i + 5)] = 'images/foliage/foliage' + i + '.png';
for(i = 1; i <= 6; i++) FILES['t' + (i + 8)] = 'images/foliage/rock' + i + '.png';

var FETCHING = 0.75;		//of the bar is for the files, the rest for getting ready
var names = Object.keys(FILES), images = {}, left = names.length, broken = null, waiting = null;
var programs = {}, ready = 0, shown = 0;

function show(){
	var bar = document.getElementById('loading_bar'), all = document.querySelectorAll('script[src]').length;
	if(!bar) return;
	var part = (Object.keys(programs).length + names.length - left) / (all + names.length);
	//how many programs there are is only known once all of the page is here
	shown = Math.max(shown, FETCHING * Math.min(1, part) + (1 - FETCHING) * ready);
	bar.firstElementChild.style.width = 100 * shown + '%';
	bar.setAttribute('aria-valuenow', Math.round(100 * shown));
}

function answer(){
	if(!waiting || !broken && left) return;
	var then = waiting;
	waiting = null;
	if(broken) then[1](broken);
	else then[0](images);
}

names.forEach(function(name){
	var image = new Image();
	image.onload = function(){
		images[name] = image;
		left--;
		show();
		answer();
	};
	image.onerror = function(){
		broken = broken || FILES[name];
		answer();
	};
	image.src = FILES[name];
});

try {
	new PerformanceObserver(function(list){
		list.getEntries().forEach(function(entry){
			if(entry.initiatorType === 'script') programs[entry.name] = true;
		});
		show();
	}).observe({type: 'resource', buffered: true});
} catch(e){}		//an old browser: only the pictures count

return {
	//calls done(images) or failed(name of a file)
	pictures: function(done, failed){
		waiting = [done, failed];
		answer();
	},

	//Runs functions one after another. In between the browser can draw the bar.
	//Not with requestAnimationFrame: that waits as long as the tab is hidden.
	steps: function(list, done){
		var at = 0;
		(function next(){
			if(at === list.length) return done();
			list[at++]();
			ready = at / list.length;
			show();
			setTimeout(next, 0);
		})();
	},

	hide: function(){ document.getElementById('loading').hidden = true; },

	fail: function(text){
		document.getElementById('loading_text').textContent = text;
		document.getElementById('loading_bar').hidden = true;
	}
};

})();
