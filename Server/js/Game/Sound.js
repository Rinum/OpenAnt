/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * What the ants hear. Real recordings, see sounds/README.md. They come from
 * where things are: left or right, near or far, and from inside the nest
 * everything above ground is dull. Footsteps, the mower, rain and bug spray
 * are heard before they arrive: that is what they are for.
 *
 *	var sound = new Sound();
 *	sound.setOn(true);				//after a click, or browsers refuse
 *	sound.follow(snapshot, view);	//for every snapshot
 */
(function(root){

//Files that go on and on: [beginning, length] of the part to repeat, in seconds
var LOOPS = {mower: [0.25, 9], rain: [0.25, 12], meadow: [0.25, 26], spray: [0.2, 1.3]};
//Files with several pieces: [how many, seconds for each]
var PIECES = {grass: [8, 0.7], wood: [8, 0.7], dig: [8, 0.45], bite: [8, 0.25]};
var WHOLE = ['thunder', 'shake'];
var STEP = 32;			//ticks between two footsteps, see Nature.js
var WARNING = 140;		//ticks something can be heard before it is there

function Sound(){
	this.on = false;
	this.context = null;
	this.files = {};
	this.loops = {};		//name: {gain, pan, source}
	this.heard = {};		//what has been played for the event that goes on
	this.last = {};			//when a sound was played last
	this.before = null;		//what the last snapshot said
}

//Browsers allow sound only after the player has clicked somewhere.
Sound.prototype.start = function(){
	if(this.context) return true;
	var Audio = root.AudioContext || root.webkitAudioContext, sound = this;
	if(!Audio) return false;
	var c = this.context = new Audio(), limit = c.createDynamicsCompressor();
	this.all = c.createGain();
	this.all.connect(limit);
	limit.connect(c.destination);
	//through the ground only the low part gets into the nest
	this.ground = c.createBiquadFilter();
	this.ground.type = 'lowpass';
	this.ground.frequency.value = 18000;
	this.above = c.createGain();
	this.above.connect(this.ground);
	this.ground.connect(this.all);
	Object.keys(LOOPS).concat(Object.keys(PIECES), WHOLE).forEach(function(name){
		var request = new XMLHttpRequest();
		request.open('GET', 'sounds/' + name + '.mp3');
		request.responseType = 'arraybuffer';
		request.onload = function(){
			if(request.status === 200) c.decodeAudioData(request.response, function(buffer){ sound.files[name] = buffer; }, function(){});
		};
		request.send();
	});
	//Nothing goes on when the game does not: in the menu, or after leaving
	setInterval(function(){
		if(root.performance.now() - sound.followed > 1000) sound.quiet();
	}, 500);
	return true;
};

Sound.prototype.setOn = function(on){
	this.on = on && this.start();
	if(this.on && this.context.state === 'suspended') this.context.resume();
	if(!this.on) this.quiet();
};

Sound.prototype.quiet = function(){
	for(var name in this.loops) this.loop(name, 0);
	this.before = null;
};

//left or right
Sound.prototype.panner = function(){
	return this.context.createStereoPanner ? this.context.createStereoPanner() : this.context.createGain();
};

//How loud something that goes on is from now on. It starts by itself, and ends at 0.
Sound.prototype.loop = function(name, volume, pan, rate){
	var c = this.context, now = c.currentTime, playing = this.loops[name];
	if(!playing){
		if(!volume || !this.files[name]) return;
		playing = this.loops[name] = {gain: c.createGain(), pan: this.panner(), source: c.createBufferSource()};
		playing.gain.gain.value = 0;
		playing.source.buffer = this.files[name];
		playing.source.loop = true;
		playing.source.loopStart = LOOPS[name][0];
		playing.source.loopEnd = LOOPS[name][0] + LOOPS[name][1];
		playing.source.connect(playing.gain);
		playing.gain.connect(playing.pan);
		playing.pan.connect(this.above);
		playing.source.start(0, LOOPS[name][0]);
	}
	playing.volume = volume;
	playing.gain.gain.setTargetAtTime(volume, now, volume ? 0.3 : 0.15);
	if(playing.pan.pan && pan !== undefined) playing.pan.pan.setTargetAtTime(pan, now, 0.15);
	if(rate) playing.source.playbackRate.setTargetAtTime(rate, now, 0.2);
	if(!volume){
		playing.source.stop(now + 1.5);
		delete this.loops[name];
	}
};

//One short sound. where: from at()
Sound.prototype.play = function(name, volume, where, rate, inside){
	var c = this.context, file = this.files[name], pieces = PIECES[name];
	if(!file || volume < 0.004) return;
	var source = c.createBufferSource(), gain = c.createGain(), pan = this.panner();
	source.buffer = file;
	source.playbackRate.value = (rate || 1) * (0.92 + 0.16 * Math.random());		//never twice the same
	gain.gain.value = volume;
	if(pan.pan) pan.pan.value = where ? where.pan : 0;
	source.connect(gain);
	gain.connect(pan);
	pan.connect(inside ? this.all : this.above);
	if(pieces) source.start(0, Math.floor(Math.random() * pieces[0]) * pieces[1], pieces[1] - 0.03);
	else source.start();
};

//Not more often than every so many milliseconds
Sound.prototype.seldom = function(name, wait){
	var now = root.performance.now();
	if(now - (this.last[name] || -1e9) < wait) return false;
	this.last[name] = now;
	return true;
};

//The weight of a foot. It goes through the ground
Sound.prototype.thump = function(volume){
	var c = this.context, now = c.currentTime, tone = c.createOscillator(), gain = c.createGain();
	tone.frequency.setValueAtTime(62, now);
	tone.frequency.exponentialRampToValueAtTime(34, now + 0.18);
	gain.gain.setValueAtTime(0.0001, now);
	gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
	gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
	tone.connect(gain);
	gain.connect(this.all);
	tone.start(now);
	tone.stop(now + 0.35);
};

//Where a tile is for somebody who looks at the middle of the screen
function at(view, x, y){
	var dx = x - view.x / Sim.TILE, dy = y - view.y / Sim.TILE;
	//above, the height does not matter to those in the nest
	if(view.y >= Sim.H * Sim.TILE && y < Sim.H) dy = 6;
	return {pan: Math.max(-0.85, Math.min(0.85, dx / 22)), near: 1 / (1 + (dx * dx + dy * dy) / 200)};
}

Sound.prototype.follow = function(snapshot, view){
	if(!this.on) return;
	this.followed = root.performance.now();
	var event = snapshot.over ? null : snapshot.event, tick = snapshot.tick, kind = event && event.kind;
	var under = view.y >= Sim.H * Sim.TILE, now = this.context.currentTime, key = event && kind + event.from;
	this.ground.frequency.setTargetAtTime(under ? 420 : 18000, now, 0.12);
	this.above.gain.setTargetAtTime(under ? 0.8 : 1, now, 0.12);
	if(this.event !== key){
		this.event = key;
		this.heard = {};
	}
	//0 when it is first heard, 1 when it is there
	var near = event ? Math.max(0, Math.min(1, 1 - (event.from - tick) / WARNING)) : 0, still = snapshot.paused, place;

	this.loop('meadow', snapshot.house || still ? 0 : kind === 'rain' ? 0.12 * (1 - near) : 0.3);

	this.loop('rain', kind === 'rain' && !still && event.until - tick > 25 ? 0.06 + 0.75 * near * near : 0);
	if(kind === 'rain' && !still){
		//one from far away with the clouds, some more while it rains
		if(!this.heard.first){
			this.heard.first = true;
			if(tick < event.from) this.play('thunder', 0.45, {pan: Math.random() - 0.5}, 0.85);
			this.last.thunder = root.performance.now();
		} else if(event.until - tick > 160 && this.seldom('thunder', 13000)){
			this.play('thunder', 0.4 + 0.5 * Math.random(), {pan: Math.random() * 1.4 - 0.7});
		}
	}

	var mower = 0;
	place = null;
	if(kind === 'mower' && !still && event.until - tick > 25){
		var spot = Sim.mowerAt(event, Math.max(event.from, tick)) || [event.back ? Sim.W : 0, event.lanes[0]];
		place = at(view, spot[0] + 4, spot[1] + 4);
		mower = 0.05 + near * near * (0.2 + 0.75 * place.near);
	}
	this.loop('mower', mower, place ? place.pan : undefined, 0.94 + 0.06 * near);

	var spray = 0;
	place = null;
	if(kind === 'spray' && !still){
		place = at(view, event.at % Sim.W, Math.floor(event.at / Sim.W));
		if(!this.heard.shake){		//somebody shakes the can
			this.heard.shake = true;
			if(tick < event.from) this.play('shake', 0.25 + 0.5 * place.near, place);
		}
		if(tick >= event.from && tick < event.until - 4) spray = 0.2 + 0.8 * place.near;
	}
	this.loop('spray', spray, place ? place.pan : undefined);

	if(kind === 'feet' && !still){
		//steps far away first, then those that can be seen
		var beat = Math.floor((tick - event.from) / STEP), step = event.steps[beat];
		if(this.heard.step !== beat && (step || beat < 0)){
			this.heard.step = beat;
			var from = step || event.steps[0];
			place = at(view, from[0] + 3, from[1] + 3);
			var loud = step ? 0.3 + 0.7 * place.near : 0.05 + 0.25 * near;
			//a big foot is slower and deeper than the recording
			this.play(snapshot.house ? 'wood' : 'grass', (snapshot.house ? 1.6 : 2) * loud, place, snapshot.house ? 0.72 : 0.85);
			this.thump((snapshot.house ? 0.5 : 0.3) * loud);
		}
	}
	this.small(snapshot, view, under);
};

//The small noises of ants, only for what is on the screen
Sound.prototype.small = function(snapshot, view, under){
	var you = snapshot.you, before = this.before || {}, sound = this, half = Sim.W * Sim.H, i, place;
	if(snapshot.terrain){
		//a few tiles changed: somebody dug. Many: another world
		var dug = [], was = before.terrain;
		if(was && under)
			for(i = half; i < 2 * half && dug.length < 12; i++)
				if(was[i] !== snapshot.terrain[i]) dug.push(i);
		if(dug.length && dug.length < 12){
			place = at(view, dug[0] % Sim.W, Math.floor(dug[0] / Sim.W));
			if(place.near > 0.35 && this.seldom('dig', 160)) this.play('dig', 0.5 * place.near, place, 1.25, true);
		}
		before.terrain = snapshot.terrain;
	}
	if(you && before.id === you.id){
		if(you.energy >= before.energy + 8)
			[0, 170, 360].forEach(function(wait){ setTimeout(function(){ if(sound.on) sound.play('bite', 0.45, null, 1.3, true); }, wait); });
		else if(you.food && !before.food)
			this.play('bite', 0.2, null, 1.7, true);
	}
	before.id = you && you.id;
	before.energy = you && you.energy;
	before.food = you && you.food;
	this.before = before;

	//jaws
	if(snapshot.paused || !this.seldom('look', 130)) return;
	var fights = [];
	for(var id in view.ants){
		var ant = view.ants[id];
		if(!ant.fighting || (ant.y >= Sim.H * Sim.TILE) !== under) continue;
		place = at(view, ant.x / Sim.TILE, ant.y / Sim.TILE);
		if(place.near > 0.4) fights.push(place);
	}
	if(fights.length && Math.random() < Math.min(0.9, 0.25 + 0.08 * fights.length)){
		place = fights[Math.floor(Math.random() * fights.length)];
		this.play('bite', 0.25 * place.near, place, 1.9, true);
	}
};

root.Sound = Sound;

})(this);
