/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * How the lawn mower looks, seen from above. Dot by dot and with the light from
 * the top left, to go with the rocks and the spider. The tyres turn, the fan
 * spins, and grass flies out at the side and behind.
 *
 *	Mower.prepare();
 *	Mower.draw(c, event, tick, time, zoom);		//in the pixels of the world
 */
(function(root){

var DOT = 2;		//pixels of the world for every dot
var BAR = 44;		//dots that the handle sticks out behind. It does not hurt anybody
var L, W, H;		//size of the picture in dots. The mower proper is what Nature.js says

//from dark to light
var RED = [[74, 8, 8], [112, 14, 12], [150, 24, 18], [184, 38, 28], [210, 62, 46], [232, 104, 82], [246, 168, 146]];
var CREAM = [[120, 108, 84], [160, 148, 120], [194, 184, 154], [220, 212, 184], [238, 232, 208], [250, 246, 230], [255, 255, 246]];
var BLACK = [[14, 14, 16], [26, 26, 29], [40, 40, 44], [56, 56, 61], [76, 76, 82], [104, 104, 111], [146, 146, 154]];
var STEEL = [[50, 52, 58], [80, 83, 90], [110, 114, 122], [142, 146, 154], [174, 178, 185], [206, 209, 214], [236, 238, 240]];
var YELLOW = [[108, 76, 8], [150, 110, 14], [190, 146, 24], [222, 180, 40], [240, 206, 72], [250, 226, 120], [255, 244, 180]];
var LINE = [18, 12, 10];
var GRASS = ['#4f7a1e', '#6d9a2c', '#8fbb45', '#3c5f18', '#8a6a3a'];

var Mower = {}, art = null;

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

//A picture made by asking color(x, y) for every dot: [r, g, b] or null.
function paint(w, h, color){
	var canvas = canvasOf(w, h), c = canvas.getContext('2d'), pixels = c.createImageData(w, h);
	for(var y = 0; y < h; y++)
		for(var x = 0; x < w; x++){
			var p = color(x + 0.5, y + 0.5);
			if(!p) continue;
			var k = (y * w + x) * 4;
			for(var i = 0; i < 3; i++) pixels.data[k + i] = p[i];
			pixels.data[k + 3] = 255;
		}
	c.putImageData(pixels, 0, 0);
	return canvas;
}

//How far a point is from the edge of a box with round corners, less than 0 inside
function edge(x, y, box){
	var dx = Math.abs(x - box[0]) - box[2] + box[4], dy = Math.abs(y - box[1]) - box[3] + box[4];
	return Math.min(Math.max(dx, dy), 0) + Math.sqrt(Math.max(dx, 0) * Math.max(dx, 0) + Math.max(dy, 0) * Math.max(dy, 0)) - box[4];
}

//The shade, a little rough so that the steps between two of them do not show
function shade(ramp, light, x, y){
	var rough = (mix(Math.floor(x) * 71 + Math.floor(y) * 331) - 0.5) * 0.09 + ((Math.floor(x) + Math.floor(y)) % 2 ? 0.035 : -0.035);
	return ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor((light + rough) * ramp.length)))];
}

//A thing with a round edge as wide as bend, lit from the top left.
//box: middle, half of its sizes, and how round the corners are
function slab(x, y, box, bend, ramp, base, bare){
	var d = edge(x, y, box);
	if(d > 0) return null;
	if(d > -1.1 && !bare) return LINE;
	var dx = edge(x + 0.5, y, box) - edge(x - 0.5, y, box), dy = edge(x, y + 0.5, box) - edge(x, y - 0.5, box);
	var slope = Math.max(0, 1 + d / bend);
	//big flat parts are a little brighter at the top left as well
	var flat = -((x - box[0]) / box[2] * 0.05 + (y - box[1]) / box[3] * 0.07);
	return shade(ramp, (base || 0.52) + flat - slope * (dx * 0.27 + dy * 0.36), x, y);
}

//The whole mower but for what moves. back: it drives to the left. The light
//stays where it is, so this is not simply the same picture turned around.
function body(back){
	function box(f, s, half_f, half_s, corner){ return [back ? L - f : f, back ? H - s : s, half_f, half_s, corner]; }
	var middle = H / 2, deck = BAR + W / 2;
	var skirt = box(deck, middle, W / 2 - 1, middle - 9, 24), hull = box(deck, middle, W / 2 - 3, middle - 11, 22);
	var hood = box(deck - 2, middle, W / 2 - 13, middle - 24, 18), bumper = box(L - 4, middle, 3.5, 30, 3);
	var chute = box(deck - 1, H - 9, 13, 8, 3), base = box(deck - 3, middle, 25, 23, 9);
	var fins = box(deck + 25, middle, 8, 13, 2), plug = box(deck + 35, middle, 3, 2.5, 1.5);
	var tank = box(deck - 23, middle + 17, 9, 12, 5), cap = box(deck - 23, middle + 18, 5, 5, 5);
	var pipe = box(deck + 6, middle - 29, 13, 6, 5), filter = box(deck + 8, middle + 28, 11, 6, 3);
	var shroud = box(deck - 1, middle, 20, 20, 20);
	var tubes = [box(BAR / 2 + 10, middle - 26, BAR / 2 + 8, 2.6, 2.5), box(BAR / 2 + 10, middle + 26, BAR / 2 + 8, 2.6, 2.5)];
	var brace = box(BAR - 10, middle, 2.2, 26, 1), bar = box(4.5, middle, 3, 28, 3);
	var grips = [box(4.5, middle - 18, 4, 11, 3.5), box(4.5, middle + 18, 4, 11, 3.5)], lever = box(9, middle + 4, 5, 2.4, 2);
	var bolts = [box(BAR + 11, middle - 26, 3, 3, 3), box(BAR + 11, middle + 26, 3, 3, 3)];

	return paint(L, H, function(x, y){
		var f = back ? L - x : x, s = back ? H - y : y, p;
		//from the top to the bottom: what is found first covers the rest
		p = slab(x, y, lever, 2, YELLOW) || slab(x, y, grips[0], 3.5, BLACK, 0.42) || slab(x, y, grips[1], 3.5, BLACK, 0.42);
		if(p) return edge(x, y, lever) > 0 && p !== LINE && Math.floor(s) % 3 === 0 ? BLACK[0] : p;		//rubber with grooves
		p = slab(x, y, bar, 3, STEEL) || slab(x, y, bolts[0], 3, STEEL, 0.6) || slab(x, y, bolts[1], 3, STEEL, 0.6) ||
			slab(x, y, tubes[0], 2.6, STEEL) || slab(x, y, tubes[1], 2.6, STEEL) || slab(x, y, brace, 2.2, STEEL, 0.44);
		if(p) return p;
		//the cable from the lever to the engine
		if(f > 12 && f < deck - 18 && Math.abs(s - middle - 5 - 7 * Math.sin((f - 12) / (deck - 30) * Math.PI)) < 0.8) return BLACK[1];

		p = slab(x, y, cap, 3, YELLOW, 0.5);
		if(p) return p;
		p = slab(x, y, shroud, 6, BLACK, 0.44);
		if(p){
			var far = Math.sqrt((f - deck + 1) * (f - deck + 1) + (s - middle) * (s - middle));
			return far < 14 ? far > 12.8 ? STEEL[1] : BLACK[0] : p;		//the hole for the fan
		}
		p = slab(x, y, plug, 2, CREAM, 0.6) || slab(x, y, tank, 5, STEEL, 0.36);
		if(p) return p;
		p = slab(x, y, fins, 2, STEEL, 0.6);
		if(p) return p !== LINE && Math.floor(s) % 3 === 0 ? STEEL[0] : p;		//to keep it cool
		p = slab(x, y, pipe, 5, STEEL, 0.5);
		if(p) return p !== LINE && Math.abs(s - middle + 29) < 2.5 && Math.floor(f) % 4 === 0 && Math.abs(f - deck - 6) < 9 ? BLACK[0] : p;
		p = slab(x, y, filter, 3, BLACK, 0.5);
		if(p) return p !== LINE && Math.floor(f) % 3 === 0 && Math.abs(f - deck - 8) < 8 ? BLACK[0] : p;
		p = slab(x, y, base, 4, STEEL, 0.3);
		if(p) return p;

		//two stripes over the hood
		var stripe = Math.abs(Math.abs(s - middle) - 34) < 2.6;
		p = slab(x, y, hood, 7, stripe ? CREAM : RED, 0.6, true);
		if(p) return edge(x, y, hood) > -0.9 ? RED[1] : p;
		p = slab(x, y, bumper, 3, BLACK, 0.5);
		if(p) return p;
		p = slab(x, y, hull, 12, RED, 0.5);
		//screws along the edge
		if(p && p !== LINE && edge(x, y, hull) < -5 && edge(x, y, hull) > -7.2 && (Math.floor(f + 3) % 17 < 2 || Math.floor(s + 2) % 19 < 2)) return STEEL[5];
		if(p) return p;
		p = slab(x, y, chute, 3, BLACK, 0.4);
		if(p) return p !== LINE && s > H - 7 ? BLACK[0] : p;
		return slab(x, y, skirt, 4, RED, 0.2);
	});
}

//A wheel from above in four steps of its tread, light on the upper side
function tyre(step){
	return paint(30, 15, function(x, y){
		var box = [15, 7.5, 14.5, 7, 4], p = slab(x, y, box, 6, BLACK, 0.4);
		if(!p || p === LINE) return p;
		var tread = (Math.floor(x + Math.abs(y - 7.5) * 0.6) + step * 1.5) % 6;
		return tread < 2 && Math.abs(y - 7.5) < 5.5 ? BLACK[0] : p;
	});
}

function wheel(){		//the fan under its lid
	return paint(26, 26, function(x, y){
		var dx = x - 13, dy = y - 13, far = Math.sqrt(dx * dx + dy * dy);
		if(far > 12.5) return null;
		if(far < 4.6) return far > 3.6 ? LINE : shade(YELLOW, 0.62 - (dx + dy) * 0.05, x, y);
		var blade = ((Math.atan2(dy, dx) + far * 0.07) / (2 * Math.PI) * 9 + 9) % 1;
		return blade < 0.5 ? shade(STEEL, 0.34 + blade * 0.7, x, y) : BLACK[0];
	});
}

//all black, for the shadow
function dark(picture){
	var canvas = canvasOf(picture.width, picture.height), c = canvas.getContext('2d');
	c.drawImage(picture, 0, 0);
	c.globalCompositeOperation = 'source-in';
	c.fillStyle = '#000';
	c.fillRect(0, 0, canvas.width, canvas.height);
	return canvas;
}

Mower.prepare = function(){
	if(art) return;
	W = Sim.MOWER_LENGTH * Sim.TILE / DOT;
	H = Sim.MOWER_W * Sim.TILE / DOT;
	L = W + BAR;
	art = {bodies: [body(false), body(true)], tyres: [0, 1, 2, 3].map(tyre), fan: wheel()};
	art.shadows = art.bodies.map(dark);
};

//where the wheels are: dots from the back and from the side
function eachWheel(back, x, y, draw){
	[BAR + 17, L - 17].forEach(function(f){
		[8, H - 8].forEach(function(s){
			draw(x + ((back ? L - f : f) - 15) * DOT, y + ((back ? H - s : s) - 7.5) * DOT);
		});
	});
}

Mower.draw = function(c, event, tick, time, zoom){
	var at = Sim.mowerAt(event, tick);
	if(!at) return;
	Mower.prepare();
	var back = at[2], ahead = back ? -1 : 1, which = back ? 1 : 0, smooth = c.imageSmoothingEnabled, i, age, n;
	//it shakes. Whole dots, or it would look blurred
	var x = Math.round(at[0] * Sim.TILE) - (back ? 0 : BAR * DOT), y = at[1] * Sim.TILE + (Math.sin(time / 18) > 0 ? 1 : 0);
	var w = L * DOT, h = H * DOT, tail = back ? x + W * DOT : x + BAR * DOT;
	c.imageSmoothingEnabled = zoom < 0.9;		//sharp dots, unless they are smaller than those of the screen

	c.globalAlpha = 0.33;
	c.drawImage(art.shadows[which], x + 10, y + 14, w, h);
	c.globalAlpha = 1;

	//cut grass and dirt behind it, and in a wide arc out of the side
	for(i = 0; i < 90; i++){
		age = time / (420 + 160 * mix(i * 19)) + mix(i * 77);
		n = Math.floor(age) * 131 + i * 17;
		age %= 1;
		var gx, gy;
		if(i < 46){
			gx = tail - ahead * age * 150;
			gy = y + h * (0.08 + 0.84 * mix(n)) + (mix(n + 5) - 0.5) * 60 * age;
		} else {
			gx = tail + ahead * (W * DOT * (0.36 + 0.22 * mix(n)) - age * (40 + 70 * mix(n + 3)));
			gy = (back ? y + 6 : y + h - 6) + ahead * (Math.sin(age * 2.2) * (45 + 55 * mix(n + 9)));
		}
		c.globalAlpha = Math.min(1, 1.6 * (1 - age));
		c.fillStyle = GRASS[Math.floor(mix(n + 7) * GRASS.length)];
		//blades turn while they fly
		var flat = Math.floor(age * 8 + i) % 2;
		c.fillRect(Math.round(gx / DOT) * DOT, Math.round(gy / DOT) * DOT, flat ? 8 : 4, flat ? 4 : 6);
	}
	c.globalAlpha = 1;

	var turn = art.tyres[Math.floor(((at[0] * Sim.TILE / 3) % 4 + 4) % 4)];
	eachWheel(back, x, y, function(wx, wy){ c.drawImage(turn, wx, wy, 30 * DOT, 15 * DOT); });
	c.drawImage(art.bodies[which], x, y, w, h);

	c.save();
	c.translate(x + (back ? L - BAR - W / 2 + 1 : BAR + W / 2 - 1) * DOT, y + h / 2);
	c.rotate(time / 45 % (2 * Math.PI));
	c.drawImage(art.fan, -13 * DOT, -13 * DOT, 26 * DOT, 26 * DOT);
	c.restore();

	//smoke from the exhaust
	c.fillStyle = '#c9c4ba';
	for(i = 0; i < 6; i++){
		age = (time / 900 + i / 6) % 1;
		c.globalAlpha = 0.34 * (1 - age);
		c.beginPath();
		c.arc(tail + ahead * (W * DOT * 0.56 - age * 120), y + h / 2 + ahead * (-58 - age * 16 + 6 * Math.sin(i * 9 + age * 5)), 6 + age * 18, 0, 2 * Math.PI);
		c.fill();
	}
	c.globalAlpha = 1;
	c.imageSmoothingEnabled = smooth;
};

root.Mower = Mower;

})(this);
