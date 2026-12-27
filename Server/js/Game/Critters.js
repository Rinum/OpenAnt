/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * Paints everything that is not an ant: caterpillar, sow bugs, ant lions,
 * spider, feet, lawn mower, rain, bug spray, and the floor of the house. All of
 * it pixel by pixel, to go with the ants and the ground.
 */
(function(root){

var TILE = Sim.TILE;
//N S E W NW NE SW SE, as the ants
var ANGLES = [-90, 90, 0, 180, -135, -45, 135, 45].map(function(a){ return a * Math.PI / 180; });

var Critters = {}, art = {}, floors = {};

function canvasOf(w, h){
	var canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	return canvas;
}

//any number to an unpredictable one from 0 to 1
function mix(n){
	n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
	n = Math.imul(n ^ (n >>> 12), 0x297a2d39);
	return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
}

//A picture made by asking color(x, y) for every pixel: [r, g, b, a] or null.
function paint(w, h, color){
	var canvas = canvasOf(w, h), c = canvas.getContext('2d'), pixels = c.createImageData(w, h);
	for(var y = 0; y < h; y++)
		for(var x = 0; x < w; x++){
			var p = color(x + 0.5, y + 0.5);
			if(!p) continue;
			var k = (y * w + x) * 4;
			for(var i = 0; i < 3; i++) pixels.data[k + i] = p[i];
			pixels.data[k + 3] = p[3] === undefined ? 255 : p[3];
		}
	c.putImageData(pixels, 0, 0);
	return canvas;
}

//The color of a rounded thing with its middle at cx, cy: dark outline, light
//from the top left. ramp: from dark to light. Returns null outside of it.
function round(x, y, cx, cy, rx, ry, ramp, outline){
	var nx = (x - cx) / rx, ny = (y - cy) / ry, far = Math.sqrt(nx * nx + ny * ny);
	if(far > 1) return null;
	if(far > 1 - 1.1 / Math.min(rx, ry)) return outline;
	var light = 0.52 * Math.sqrt(1 - far * far) - 0.55 * nx - 0.65 * ny;
	return ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor((light + 0.45) * 0.72 * ramp.length)))];
}

var GREEN = [[66, 88, 26], [92, 116, 38], [122, 146, 54], [152, 174, 78], [184, 200, 116]];
var BROWN = [[70, 38, 14], [98, 56, 22], [128, 78, 34], [158, 104, 52]];
var GREY = [[54, 60, 72], [76, 84, 98], [102, 112, 128], [134, 146, 162], [170, 182, 196]];
var STONE = [[92, 92, 92], [130, 130, 130], [168, 168, 168], [206, 206, 206], [232, 232, 232]];
var EGG = [[190, 180, 150], [220, 212, 186], [240, 236, 218], [252, 250, 240]];

Critters.prepare = function(){
	art.body = paint(15, 15, function(x, y){ return round(x, y, 7.5, 7.5, 7, 7, GREEN, [30, 52, 10]); });
	art.head = paint(13, 13, function(x, y){ return round(x, y, 6.5, 6.5, 6, 6, BROWN, [36, 18, 6]); });
	art.stone = paint(12, 12, function(x, y){ return round(x, y, 6, 6, 5, 5, STONE, [40, 40, 40]); });
	art.young = paint(12, 12, function(x, y){ return round(x, y, 6, 6, 3.4, 5, EGG, [109, 90, 58]); });
	//a shell of plates, facing right
	art.sow = paint(28, 20, function(x, y){
		var p = round(x, y, 14, 10, 12, 7.5, GREY, [22, 26, 34]);
		if(p && p !== undefined && Math.floor(x) % 4 === 1 && x > 4 && x < 23) return [p[0] * 0.55, p[1] * 0.55, p[2] * 0.6];
		if(!p && Math.floor(x) % 3 === 0 && x > 6 && x < 23 && Math.abs(y - 10) < 9.5) return [30, 30, 36];
		if(!p && x >= 25 && x < 28 && Math.abs(Math.abs(y - 10) - (x - 22)) < 1) return [30, 30, 36];
		return p;
	});
	art.rolled = paint(18, 18, function(x, y){
		var p = round(x, y, 9, 9, 8, 8, GREY, [22, 26, 34]);
		return p && Math.abs(Math.hypot(x - 9, y - 14) % 4 - 2) < 0.6 ? [p[0] * 0.55, p[1] * 0.55, p[2] * 0.6] : p;
	});
	//loose dirt sliding down to the middle
	art.pit = paint(96, 96, function(x, y){
		var dx = x - 48, dy = y - 48, far = Math.sqrt(dx * dx + dy * dy), noise = mix(Math.floor(x) * 97 + Math.floor(y) * 1013);
		var edge = 42 + 3 * Math.sin(Math.atan2(dy, dx) * 5) + noise * 2;
		if(far > edge) return null;
		var deep = 1 - far / edge, light = (dx * 0.55 + dy * 0.65) / (far + 1) * 0.35;		//lit from the top left: the far wall is bright
		var k = 0.98 - deep * 0.75 + light + (noise - 0.5) * 0.16;
		if(far > edge - 5) k = 1.12 + (noise - 0.5) * 0.3;
		return [Math.min(255, 158 * k), Math.min(255, 112 * k), Math.min(255, 66 * k)];
	});
	art.shoe = shoe();
	art.mower = mower();
};

//Things of the size of the garden are painted small and shown four times as big.
var BIG = 4;

function shoe(){
	var w = Sim.FOOT_W * TILE / BIG, h = Sim.FOOT_H * TILE / BIG;	//40 x 80, toes at the top
	return paint(w, h, function(x, y){
		var t = y / h, half = w / 2 * (t < 0.42 ? 0.98 : t < 0.68 ? 0.98 - (t - 0.42) * 0.9 : 0.75 + (t - 0.68) * 0.25);
		var nx = (x - w / 2) / half, top = t < 0.24 ? (0.24 - t) / 0.24 : 0, end = t > 0.86 ? (t - 0.86) / 0.14 : 0;
		var far = Math.sqrt(nx * nx + top * top + end * end);
		if(far > 1) return null;
		var noise = (mix(Math.floor(x) * 31 + Math.floor(y) * 517) - 0.5) * 10;
		if(far > 0.93) return [28 + noise, 22 + noise, 20 + noise];
		if(far > 0.82) return [196 + noise, 188 + noise, 170 + noise];	//the sole
		var hole = Math.hypot((x - w / 2) / 11, (y - h * 0.74) / 14);
		if(hole < 1) return hole > 0.86 ? [30, 34, 60] : [60 + noise + (1 - hole) * 30, 84 + noise + (1 - hole) * 30, 140 + noise + (1 - hole) * 30];	//jeans
		var light = -nx * 26 - (t - 0.4) * 30 + noise;
		if(t > 0.3 && t < 0.56 && Math.abs(nx) < 0.42 && Math.floor(y / 3) % 2) return [226, 222, 210];		//laces
		return [124 + light, 72 + light * 0.8, 40 + light * 0.6];
	});
}

function mower(){
	var w = Sim.MOWER_LENGTH * TILE / BIG, h = Sim.MOWER_W * TILE / BIG;	//48 x 64, driving to the right
	return paint(w, h, function(x, y){
		var noise = (mix(Math.floor(x) * 71 + Math.floor(y) * 331) - 0.5) * 12, cy = h / 2;
		//wheels
		if((x < 13 && x > 1 || x > w - 14 && x < w - 2) && (y < 9 || y > h - 9))
			return Math.floor(x / 2) % 2 ? [24, 24, 24] : [46, 46, 48];
		if(y < 5 || y > h - 5) return null;
		//handle bars at the back
		if(x < 6) return Math.abs(Math.abs(y - cy) - 15) < 1.6 ? [40, 40, 44] : null;
		var dx = (x - w / 2 - 3) / (w / 2 - 3), dy = (y - cy) / (h / 2 - 5), far = Math.pow(Math.abs(dx), 4) + Math.pow(Math.abs(dy), 4);
		if(far > 1) return null;
		if(far > 0.82) return [70, 8, 6];
		var engine = Math.hypot((x - w / 2 - 2) / 13, (y - cy) / 13);
		if(engine < 1){
			if(engine > 0.88) return [20, 20, 22];
			if(engine < 0.34) return [226, 196, 40];
			return Math.floor((Math.atan2(y - cy, x - w / 2 - 2) + Math.PI) * 4) % 2 ? [92 + noise, 94 + noise, 100 + noise] : [58 + noise, 60 + noise, 66 + noise];
		}
		var light = -dx * 14 - dy * 26 + noise;
		return [196 + light, 30 + light * 0.5, 24 + light * 0.4];
	});
}

function turned(c, x, y, angle, work){
	c.save();
	c.translate(x, y);
	c.rotate(angle);
	work();
	c.restore();
}

//middle of the bug at x, y. time in milliseconds
Critters.drawBug = function(c, bug, x, y, time){
	var angle = ANGLES[bug.dir], i;
	if(bug.kind === Sim.CATERPILLAR){
		//a wave runs through it, and it squirms when it is held
		var dx = Math.cos(angle), dy = Math.sin(angle), speed = bug.busy ? 60 : 160, width = bug.busy ? 4 : 1.6;
		c.fillStyle = 'rgba(0,0,0,0.3)';
		for(i = 5; i >= 0; i--){
			var side = Math.sin(time / speed - i * 1.1) * width, back = 14 - i * 8.5;
			var sx = Math.round(x + dx * back - dy * side), sy = Math.round(y + dy * back + dx * side);
			c.fillRect(sx - 5, sy - 3, 13, 11);
			c.drawImage(i ? art.body : art.head, sx - 7, sy - 7);
		}
	} else if(bug.kind === Sim.SOW_BUG){
		c.fillStyle = 'rgba(0,0,0,0.3)';
		c.fillRect(Math.round(x) - 8, Math.round(y) - 3, 20, 12);
		if(bug.busy) c.drawImage(art.rolled, Math.round(x) - 9, Math.round(y) - 9);
		else turned(c, Math.round(x), Math.round(y), angle, function(){ c.drawImage(art.sow, -14, -10 + (Math.sin(time / 90) > 0 ? 0 : 0.6)); });
	}
};

//the pit goes under everything else, 3 x 3 tiles
Critters.drawPit = function(c, bug, x, y, time){
	c.drawImage(art.pit, Math.round(x) - 48, Math.round(y) - 48);
	var open = bug.busy ? 1 : 4 + 2.5 * Math.sin(time / 420);		//jaws
	c.strokeStyle = '#2a1608';
	c.lineWidth = 3;
	c.lineCap = 'round';
	for(var side = -1; side <= 1; side += 2){
		c.beginPath();
		c.moveTo(x + side * 3, y + 5);
		c.quadraticCurveTo(x + side * (5 + open), y - 3, x + side * open * 0.6, y - 11);
		c.stroke();
	}
	c.fillStyle = '#4a2a12';
	c.fillRect(Math.round(x) - 4, Math.round(y) + 2, 8, 6);
};

//a rock or an egg between the jaws
Critters.drawHeld = function(c, what, x, y){
	c.drawImage(what === 'rock' ? art.stone : art.young, Math.round(x) - 6, Math.round(y) - 6);
};

//Drawn at half the size and shown twice as big, so that its legs have pixels too
Critters.drawSpider = function(c, spider, x, y, time){
	var small = art.spider = art.spider || canvasOf(56, 56), s = small.getContext('2d');
	s.setTransform(1, 0, 0, 1, 0, 0);
	s.clearRect(0, 0, 56, 56);
	s.translate(28, 28);
	s.rotate(ANGLES[spider.dir]);
	s.scale(0.5, 0.5);
	s.lineCap = 'round';
	for(var pass = 0; pass < 2; pass++){
		s.strokeStyle = pass ? '#4a3322' : '#120a05';
		s.lineWidth = pass ? 2 : 5;
		for(var side = -1; side <= 1; side += 2)
			for(var leg = 0; leg < 4; leg++){
				var swing = spider.rest ? 0 : Math.sin(time / 70 + leg * 1.7 + side) * 4;
				var out = -20 + leg * 14 + swing;
				s.beginPath();
				s.moveTo(-4 + leg * 4, 0);
				s.lineTo(out * 0.7, side * 19);
				s.lineTo(out * 1.35, side * 36);
				s.stroke();
			}
	}
	function blob(cx, cy, rx, ry, color){
		s.fillStyle = color;
		s.beginPath();
		s.ellipse(cx, cy, rx, ry, 0, 0, 2 * Math.PI);
		s.fill();
	}
	blob(-14, 0, 19, 16, '#120a05');
	blob(-14, 0, 17, 14, '#3a281c');
	blob(-17, -3, 10, 7, '#5c4330');
	blob(-20, 4, 4, 3, '#8a6a4a');
	blob(8, 0, 12, 11, '#120a05');
	blob(8, 0, 10, 9, '#33221a');
	s.fillStyle = '#f2e9d2';
	s.fillRect(13, -6, 4, 4);
	s.fillRect(13, 2, 4, 4);
	var smooth = c.imageSmoothingEnabled;
	c.imageSmoothingEnabled = false;
	c.drawImage(small, Math.round(x) - 56, Math.round(y) - 56, 112, 112);
	c.imageSmoothingEnabled = smooth;
};

/*
 * What comes from above. tick: the time in the game, with fractions
 */

function big(c, picture, x, y, w, h){
	var smooth = c.imageSmoothingEnabled;
	c.imageSmoothingEnabled = false;
	c.drawImage(picture, x, y, w, h);
	c.imageSmoothingEnabled = smooth;
}

Critters.drawFeet = function(c, event, tick){
	var w = Sim.FOOT_W * TILE, h = Sim.FOOT_H * TILE;
	event.steps.forEach(function(step, i){
		var since = tick - step[2];
		if(since < -Sim.SHADOW || since > Sim.FOOT_DOWN + 10) return;
		//the shadow gets darker and the shoe bigger, then it lifts off again
		var up = since < 0 ? -since / Sim.SHADOW : since > Sim.FOOT_DOWN ? (since - Sim.FOOT_DOWN) / 10 : 0;
		var cx = step[0] * TILE + (event.turned ? h : w) / 2, cy = step[1] * TILE + (event.turned ? w : h) / 2;
		var angle = event.turned ? (event.back ? -Math.PI / 2 : Math.PI / 2) : (event.back ? 0 : Math.PI);
		turned(c, cx, cy, angle, function(){
			c.globalAlpha = 0.45 * (1 - up * 0.8);
			c.fillStyle = '#000';
			c.beginPath();
			c.ellipse(0, 0, w / 2 * (1 - up * 0.3), h / 2 * (1 - up * 0.3), 0, 0, 2 * Math.PI);
			c.fill();
			if(up < 0.35){
				var size = 1 + up * 0.7;
				c.globalAlpha = 1 - up / 0.35 * 0.8;
				//left foot, right foot
				if(i % 2) c.scale(-1, 1);
				big(c, art.shoe, -w / 2 * size, -h / 2 * size - up * 60, w * size, h * size);
			}
		});
		c.globalAlpha = 1;
	});
};

Critters.drawMower = function(c, event, tick, time){
	var at = Sim.mowerAt(event, tick);
	if(!at) return;
	var w = Sim.MOWER_LENGTH * TILE, h = Sim.MOWER_W * TILE, x = at[0] * TILE, y = at[1] * TILE;
	c.fillStyle = 'rgba(0,0,0,0.35)';
	c.fillRect(x + 8, y + 14, w - 8, h - 16);
	turned(c, x + w / 2, y + h / 2 + Math.sin(time / 18) * 1.5, at[2] ? Math.PI : 0, function(){
		big(c, art.mower, -w / 2, -h / 2, w, h);
	});
	//grass and dirt fly out behind it
	c.fillStyle = '#7da03c';
	for(var i = 0; i < 46; i++){
		var age = (time / 380 + mix(i * 77)) % 1, out = age * 130;
		var gx = at[2] ? x + w + out : x - out, gy = y + h * mix(i * 31 + 5) + (mix(i * 13) - 0.5) * 70 * age;
		c.globalAlpha = 1 - age;
		c.fillRect(Math.round(gx), Math.round(gy), 4, 4);
	}
	c.globalAlpha = 1;
};

Critters.drawSpray = function(c, event, tick, time){
	var passed = tick - event.from;
	if(passed < 0) return;
	var x = (event.at % Sim.W + 0.5) * TILE, y = (Math.floor(event.at / Sim.W) + 0.5) * TILE, r = event.radius * TILE;
	var thick = Math.min(1, passed / 12) * Math.min(1, (event.until - tick) / 20);
	c.fillStyle = '#e6f2d8';
	for(var i = 0; i < 40; i++){
		var angle = mix(i * 17) * 6.283 + time / 4000, far = Math.sqrt(mix(i * 29)) * r * 0.85;
		c.globalAlpha = Math.max(0, 0.22 * thick);
		c.beginPath();
		c.arc(x + Math.cos(angle) * far, y + Math.sin(angle) * far, r * (0.18 + mix(i * 41) * 0.14), 0, 2 * Math.PI);
		c.fill();
	}
	c.globalAlpha = 1;
};

//Over the whole screen, so it is drawn in screen pixels. strength: 0 to 1
Critters.drawRain = function(c, w, h, strength, time){
	c.fillStyle = 'rgba(20,28,60,' + (0.34 * strength).toFixed(3) + ')';
	c.fillRect(0, 0, w, h);
	c.fillStyle = '#b9cdf0';
	var drops = Math.min(260, w * h / 3200) * strength;
	for(var i = 0; i < drops; i++){
		var age = (time / (260 + 120 * mix(i * 7)) + mix(i * 53)) % 1, round = Math.floor(time / (260 + 120 * mix(i * 7)) + mix(i * 53));
		var x = mix(i * 101 + round * 1009) * w, y = mix(i * 211 + round * 2003) * h;
		if(age < 0.7){
			c.globalAlpha = 0.55;
			c.fillRect(Math.round(x + (0.7 - age) * 24), Math.round(y - (0.7 - age) * 190), 2, 16);
		} else {	//a splash
			c.globalAlpha = 0.5 * (1 - age) / 0.3;
			var r = 3 + (age - 0.7) * 18;
			c.fillRect(Math.round(x - r), Math.round(y), 3, 2);
			c.fillRect(Math.round(x + r), Math.round(y), 3, 2);
			c.fillRect(Math.round(x), Math.round(y - r * 0.6), 2, 2);
		}
	}
	c.globalAlpha = 1;
};

/*
 * The house: kitchen tiles, with things on them that ants have to walk around
 */

var THINGS = [
	null, null, null, null, null, null,
	function(x, y, n){ return n > 0.9 ? [214, 178, 104] : n > 0.86 ? [168, 128, 62] : null; },			//crumbs
	function(x, y, n){ return Math.hypot(x - 15, y - 18) < 9 && n > 0.55 ? [150, 150, 156] : null; },	//dust
	function(x, y){ return Math.abs(y - 16 - 6 * Math.sin(x / 6)) < 0.8 ? [90, 60, 40] : null; },		//a hair
	function(x, y){		//a coin
		var far = Math.hypot(x - 16, y - 16);
		return far > 13 ? null : far > 11.8 ? [84, 62, 14] : far > 9.6 ? [214, 172, 62] : (Math.abs(x - 16) < 1.6 && Math.abs(y - 16) < 6) ? [120, 88, 20] : [238, 202, 96];
	},
	function(x, y){		//a button
		var far = Math.hypot(x - 16, y - 16);
		if(far > 12) return null;
		if(far > 10.8) return [16, 40, 84];
		return Math.abs(Math.abs(x - 16) - 3) < 1.4 && Math.abs(Math.abs(y - 16) - 3) < 1.4 ? [14, 26, 54] : far > 8 ? [92, 144, 214] : [52, 100, 178];
	},
	function(x, y){		//a bottle cap
		var far = Math.hypot(x - 16, y - 16), edge = 12.5 + (Math.floor((Math.atan2(y - 16, x - 16) + 3.15) * 3.5) % 2) * 1.6;
		return far > edge ? null : far > edge - 1.4 ? [66, 8, 8] : far > 9 ? [214, 52, 44] : far > 7.8 ? [240, 232, 220] : [190, 30, 26];
	},
	function(x, y){ return round(x, y, 16, 16, 6, 6, [[40, 90, 120], [60, 130, 170], [110, 180, 214], [180, 224, 240]], [14, 40, 60]); },		//a marble: can be lifted
	function(x, y){		//a building block
		if(x < 5 || x > 27 || y < 7 || y > 25) return null;
		if(x < 6.2 || x > 25.8 || y < 8.2 || y > 23.8) return [110, 84, 0];
		var far = Math.hypot((x - 16) % 11 - (x > 16 ? 5 : -5), y - 16);
		return far < 3.6 ? [255, 226, 90] : far < 4.6 ? [176, 138, 6] : [240, 198, 24];
	},
	function(x, y, n){		//a cork
		var p = round(x, y, 16, 16, 9, 12, [[132, 86, 46], [170, 116, 66], [198, 146, 92], [220, 174, 120]], [74, 44, 18]);
		return p && n > 0.88 ? [116, 74, 38] : p;
	}
];

//One tile of the floor. The kitchen tiles are four of ours wide.
Critters.floor = function(terrain, x, y){
	var px = x % 8, py = y % 8, kind = terrain < Sim.GROUNDS ? 0 : terrain, key = kind + '.' + px + '.' + py;
	if(floors[key]) return floors[key];
	var dark = (px >> 2) + (py >> 2) & 1, base = dark ? [150, 164, 160] : [222, 218, 204], thing = THINGS[kind];
	return floors[key] = paint(TILE, TILE, function(ix, iy){
		var n = mix(Math.floor(ix) * 131 + Math.floor(iy) * 1777 + px * 7919 + py * 104729);
		var on = thing && thing(ix, iy, mix(Math.floor(ix) * 57 + Math.floor(iy) * 911 + kind));
		if(on) return on;
		if(thing && kind >= Sim.GROUNDS + Sim.PLANTS && thing(ix - 2, iy - 2, 0)) return [base[0] * 0.6, base[1] * 0.6, base[2] * 0.6];
		var gx = (px & 3) * TILE + ix, gy = (py & 3) * TILE + iy;
		if(gx < 2 || gy < 2) return [118, 112, 102];								//the grooves
		var k = (gx < 5 || gy < 5 ? 1.07 : gx > 123 || gy > 123 ? 0.9 : 1) + (n > 0.93 ? -0.07 : n < 0.05 ? 0.05 : 0);
		return [Math.min(255, base[0] * k), Math.min(255, base[1] * k), Math.min(255, base[2] * k)];
	});
};

//What lies on such a tile, without the floor under it
Critters.thing = function(terrain){
	var thing = THINGS[terrain];
	return floors['thing' + terrain] = floors['thing' + terrain] || paint(TILE, TILE, function(x, y){
		return thing(x, y, mix(Math.floor(x) * 57 + Math.floor(y) * 911 + terrain)) || (thing(x - 2, y - 2, 0) ? [0, 0, 0, 102] : null);
	});
};

root.Critters = Critters;

})(this);
