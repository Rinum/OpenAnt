/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * Warnings to listen to: footsteps, the lawn mower, rain and bug spray. The
 * sounds are made here, there are no files.
 *
 *	var sound = new Sound();
 *	sound.on = true;
 *	sound.follow(snapshot);		//for every snapshot
 */
(function(root){

function Sound(){
	this.on = false;
	this.context = null;
	this.playing = null;	//{kind, gain, stop}
	this.steps = {};		//footsteps that were heard already
}

//Browsers allow sound only after the player has clicked somewhere.
Sound.prototype.start = function(){
	if(this.context) return true;
	var Audio = root.AudioContext || root.webkitAudioContext;
	if(!Audio) return false;
	this.context = new Audio();
	var length = this.context.sampleRate * 2, buffer = this.context.createBuffer(1, length, this.context.sampleRate), data = buffer.getChannelData(0);
	for(var i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
	this.noise = buffer;
	return true;
};

Sound.prototype.setOn = function(on){
	this.on = on && this.start();
	if(this.on && this.context.state === 'suspended') this.context.resume();
	if(!this.on) this.quiet();
};

Sound.prototype.quiet = function(){
	if(!this.playing) return;
	var gain = this.playing.gain.gain, now = this.context.currentTime, sources = this.playing.sources;
	gain.cancelScheduledValues(now);
	gain.setTargetAtTime(0, now, 0.25);
	setTimeout(function(){ sources.forEach(function(source){ source.stop(); }); }, 1500);
	this.playing = null;
};

//noise or a hum that goes on until quiet() is called
Sound.prototype.hold = function(kind){
	var c = this.context, gain = c.createGain(), filter = c.createBiquadFilter(), source = c.createBufferSource(), sources = [source];
	gain.gain.value = 0;
	source.buffer = this.noise;
	source.loop = true;
	filter.type = kind === 'spray' ? 'highpass' : kind === 'rain' ? 'bandpass' : 'lowpass';
	filter.frequency.value = {spray: 4200, rain: 1500, mower: 500}[kind];
	source.connect(filter);
	filter.connect(gain);
	source.start();
	if(kind === 'mower')
		[58, 87, 116].forEach(function(pitch){
			var engine = c.createOscillator(), part = c.createGain();
			engine.type = 'sawtooth';
			engine.frequency.value = pitch;
			part.gain.value = 0.35;
			engine.connect(part);
			part.connect(filter);
			engine.start();
			sources.push(engine);
		});
	gain.connect(c.destination);
	this.playing = {kind: kind, gain: gain, sources: sources};
};

Sound.prototype.loud = function(volume){
	this.playing.gain.gain.setTargetAtTime(volume, this.context.currentTime, 0.3);
};

//one footstep
Sound.prototype.thump = function(volume){
	var c = this.context, now = c.currentTime, tone = c.createOscillator(), gain = c.createGain();
	tone.frequency.setValueAtTime(95, now);
	tone.frequency.exponentialRampToValueAtTime(32, now + 0.22);
	gain.gain.setValueAtTime(volume, now);
	gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
	tone.connect(gain);
	gain.connect(c.destination);
	tone.start(now);
	tone.stop(now + 0.4);
};

//The sound comes before the danger does: that is what it is for.
Sound.prototype.follow = function(snapshot){
	if(!this.on) return;
	var event = snapshot.event, tick = snapshot.tick, kind = event && event.kind;
	if(this.playing && this.playing.kind !== kind) this.quiet();
	if(!event || snapshot.over) return this.quiet();
	if(kind === 'feet'){
		//steps far away first, then those that can be seen
		var beat = Math.floor((tick - event.from) / 32), key = event.from + '.' + beat;
		if(!this.steps[key]){
			this.steps = {};
			this.steps[key] = true;
			this.thump(tick >= event.from ? 0.5 : 0.08 + 0.25 * Math.max(0, 1 - (event.from - tick) / 140));
		}
		return;
	}
	if(!this.playing) this.hold(kind);
	var near = Math.max(0, 1 - Math.max(0, event.from - tick) / 140), over = event.until - tick < 25;
	this.loud(over ? 0 : {mower: 0.03 + 0.11 * near, rain: 0.02 + 0.13 * near, spray: tick >= event.from - 20 ? 0.14 : 0.03}[kind] || 0);
};

root.Sound = Sound;

})(this);
