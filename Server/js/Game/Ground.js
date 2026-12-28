/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * Paints the yard: the ground, and what grows and lies on it. The ground tiles,
 * three plants and the small rocks are the team's pictures. The rest is made
 * here, dot by dot in the same style: boulders that cover several tiles, tufts
 * of grass, ferns, leaves, twigs, pebbles and bare earth. The light comes from
 * above and a little from the left, as on the team's rocks.
 */
(function(root){

var W = 64, H = 32, TILE = 32, SHEET = 8;		//the ground repeats after so many tiles
var FAR = 2;									//how many tiles the largest things reach

var Ground = {}, sheets = null, soft = {}, sprites = {}, boulders = {};

function canvasOf(w, h){
	var canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	return canvas;
}

//any number to an unpredictable one between 0 and 1
function mix(n){
	n = Math.imul(n ^ n >>> 15, 2246822519);
	n = Math.imul(n ^ n >>> 13, 3266489917);
	return ((n ^ n >>> 16) >>> 0) / 4294967296;
}

//numbers in a row that are always the same for one start
function dice(start){
	var n = start * 7919;
	return function(from, to){ return from + mix(++n) * (to - from); };
}

//The team's tiles, turned in the four ways that keep their fine checks in step
function spread(images){
	var canvas = canvasOf(SHEET * TILE, SHEET * TILE), c = canvas.getContext('2d', {willReadFrequently: true});
	for(var y = 0; y < SHEET; y++)
		for(var x = 0; x < SHEET; x++){
			var luck = mix(x * 131 + y * 7919 + 77), way = Math.floor(luck * 4), a = way & 1 ? 0 : 1, b = way & 1, flip = way & 2 ? -1 : 1;
			c.setTransform(a * flip, b * flip, b * flip, a * flip, (x + 0.5) * TILE, (y + 0.5) * TILE);
			c.drawImage(images[Math.floor(luck * 4001) % images.length], -TILE / 2, -TILE / 2, TILE, TILE);
		}
	return c.getImageData(0, 0, canvas.width, canvas.height).data;
}

//a tile that fades away at its sides, to lay it on other ground
function fade(image){
	var canvas = canvasOf(TILE, TILE), c = canvas.getContext('2d', {willReadFrequently: true});
	c.drawImage(image, 0, 0);
	var pixels = c.getImageData(0, 0, TILE, TILE);
	for(var y = 0; y < TILE; y++)
		for(var x = 0; x < TILE; x++)
			pixels.data[(y * TILE + x) * 4 + 3] *= Math.min(1, (Math.min(x, y, TILE - 1 - x, TILE - 1 - y) + 0.5) / 5);
	c.putImageData(pixels, 0, 0);
	return canvas;
}

//rocks: the team's small ones without their ground, by terrain number
Ground.prepare = function(images, rocks){
	sheets = [spread([images.t3, images.t5]), spread([images.t0])];
	soft = {};
	for(var t = 1; t < Sim.BOULDER; t++) soft[t] = fade(images['t' + t]);
	Ground.rocks = rocks;
	sprites = {};
	KINDS.forEach(function(kind){
		sprites[kind[0]] = [];
		for(var i = 0; i < kind[1]; i++) sprites[kind[0]].push(kind[2](dice(kind[0] * 100 + i)));
	});
	boulders = {};
};

/*
 * Plants and other small things. Each one is painted by a function that gets
 * dice and returns a canvas, which goes with its middle on the tile.
 */

//A brush for round strokes made of whole pixels
function brush(c){
	return function(x, y, r, color){
		c.fillStyle = color;
		if(r <= 0.6) return c.fillRect(Math.round(x), Math.round(y), 1, 1);
		x = Math.round(x);
		y = Math.round(y);
		for(var dy = -Math.floor(r); dy <= r; dy++){
			var half = Math.floor(Math.sqrt(r * r - dy * dy));
			c.fillRect(x - half, y + dy, 2 * half + 1, 1);
		}
	};
}

//The shadow of what is on a canvas, a little lower and to the right
function shadow(canvas, dx, dy, strength){
	var out = canvasOf(canvas.width, canvas.height), c = out.getContext('2d');
	c.drawImage(canvas, dx, dy);
	c.globalCompositeOperation = 'source-in';
	c.fillStyle = 'rgba(24,12,2,' + strength + ')';
	c.fillRect(0, 0, out.width, out.height);
	c.globalCompositeOperation = 'source-over';
	c.drawImage(canvas, 0, 0);
	return out;
}

function shade(color, k){
	return 'rgb(' + color.map(function(v){ return Math.max(0, Math.min(255, Math.round(v * k))); }).join() + ')';
}

//A tuft of grass: long thin blades that bend down
function tuft(roll){
	var size = 84, canvas = canvasOf(size, size), dot = brush(canvas.getContext('2d')), n = Math.round(roll(13, 17)), blades = [], i;
	for(i = 0; i < n; i++) blades.push({at: (i + roll(-0.3, 0.3)) / n * 2 * Math.PI, long: roll(21, 34), bend: roll(-0.5, 0.5), green: roll(0.85, 1.1)});
	//those that point away from us first
	blades.sort(function(a, b){ return Math.sin(a.at) - Math.sin(b.at); });
	blades.forEach(function(blade){
		for(var pass = 0; pass < 3; pass++)		//the dark edge, the blade, and the light on it
			for(var part = 0.06; part <= 1; part += 0.6 / blade.long){
				var at = blade.at + blade.bend * part * part, far = blade.long * part * (1 - 0.1 * part);
				var x = size / 2 + Math.cos(at) * far, y = size / 2 - 1 + Math.sin(at) * far * 0.86 + part * part * 3;
				var wide = 1.9 * Math.min(1, 0.55 + part) * (1 - part * part * 0.85);
				if(pass === 0) dot(x, y, wide + 0.7, '#16330e');
				if(pass === 1) dot(x, y, wide, shade([52 + 40 * part, 118 + 40 * part, 28], blade.green));
				if(pass === 2 && part > 0.25 && part < 0.85) dot(x - 0.4, y - 0.8, 0.5, shade([134, 192, 62], blade.green));
			}
	});
	dot(size / 2, size / 2, 3, '#1c3f10');
	return shadow(canvas, 3, 4, 0.42);
}

//A fern leaf: a stem with small leaves on both sides
function fern(roll){
	var size = 76, canvas = canvasOf(size, size), dot = brush(canvas.getContext('2d')), at = roll(0, 2 * Math.PI), bend = roll(-0.35, 0.35), long = roll(48, 60);
	var x = size / 2 - Math.cos(at + bend / 2) * long / 2, y = size / 2 - Math.sin(at + bend / 2) * long / 2, stem = [], i;
	for(i = 0; i <= long; i++){
		stem.push([x, y, at + bend * i / long]);
		x += Math.cos(at + bend * i / long);
		y += Math.sin(at + bend * i / long);
	}
	[0, 1].forEach(function(pass){
		for(i = 9; i < long - 1; i += 4)
			[-1, 1].forEach(function(side){
				var part = (i - 9) / (long - 9), leaf = (4 + 11 * Math.sin(Math.PI * Math.min(1, 0.22 + part * 0.8))), way = stem[i][2] + side * 1.05;
				for(var k = 0; k <= leaf; k += 0.5){
					var wide = 1.7 * Math.sin(Math.PI * Math.min(1, 0.25 + 0.75 * k / leaf)), lx = stem[i][0] + Math.cos(way) * k, ly = stem[i][1] + Math.sin(way) * k;
					if(!pass) dot(lx, ly, wide + 0.8, '#1d3410');
					else dot(lx, ly, wide, shade([84, 128, 40], 0.86 + 0.3 * k / leaf + (side * Math.cos(stem[i][2]) < 0 ? 0.14 : 0)));
				}
			});
	});
	stem.forEach(function(s, k){ dot(s[0], s[1], k < 8 ? 1 : 0.5, k < 8 ? '#5d4a1c' : '#c2cf72'); });
	return shadow(canvas, 2, 3, 0.4);
}

//A few round leaves close to the ground
function leaves(roll){
	var size = 40, canvas = canvasOf(size, size), dot = brush(canvas.getContext('2d')), n = Math.round(roll(3, 5.4)), start = roll(0, 6), i;
	for(i = 0; i < n; i++){
		var at = start + i / n * 2 * Math.PI + roll(-0.25, 0.25), far = roll(5.5, 7.5), r = roll(4, 5.4), x = size / 2 + Math.cos(at) * far, y = size / 2 + Math.sin(at) * far * 0.9, green = roll(0.85, 1.12);
		dot(x, y, r + 1, '#14290f');
		dot(x, y, r, shade([44, 92, 34], green));
		dot(x - 0.6, y - 0.9, r - 1.6, shade([66, 122, 44], green));
		for(var k = 1; k < far + r - 2; k++) dot(size / 2 + Math.cos(at) * k, size / 2 + Math.sin(at) * k * 0.9, 0.5, shade([116, 160, 70], green));
	}
	return shadow(canvas, 2, 2, 0.4);
}

//A dry twig with a branch or two
function twig(roll){
	var size = 72, canvas = canvasOf(size, size), dot = brush(canvas.getContext('2d')), at = roll(-0.9, 0.9), lines = [];
	function grow(x, y, way, long, wide, more){
		var line = [], bend = roll(-0.02, 0.02);
		for(var i = 0; i < long; i++){
			line.push([x, y, wide * (1 - 0.55 * i / long)]);
			if(more && i > long * 0.25 && i < long * 0.8 && roll(0, 1) < 0.085 && lines.length < 3) grow(x, y, way + (roll(0, 1) < 0.5 ? -1 : 1) * roll(0.5, 0.9), long * roll(0.25, 0.42), wide * 0.65, false);
			if(i % 9 === 8) bend = roll(-0.035, 0.035);
			way += bend;
			x += Math.cos(way);
			y += Math.sin(way);
		}
		lines.push(line);
	}
	var long = roll(40, 56);
	grow(size / 2 - Math.cos(at) * long / 2, size / 2 - Math.sin(at) * long / 2, at, long, 2, true);
	lines.forEach(function(line){ line.forEach(function(p){ dot(p[0], p[1], p[2] + 0.8, '#2b1808'); }); });
	lines.forEach(function(line){
		line.forEach(function(p, i){
			dot(p[0], p[1], p[2], i % 11 === 5 ? '#5a3a1a' : '#7d5629');
			dot(p[0], p[1] - p[2] * 0.6, 0.5, '#b38a52');
		});
	});
	return shadow(canvas, 2, 3, 0.45);
}

//Pebbles, each a tiny round rock
function pebbles(roll){
	var size = 44, canvas = canvasOf(size, size), dot = brush(canvas.getContext('2d')), n = Math.round(roll(5, 11));
	for(var i = 0; i < n; i++){
		var at = roll(0, 2 * Math.PI), far = roll(0, 1) * 15, r = i < 2 ? roll(2, 3.2) : roll(0.8, 1.9), x = size / 2 + Math.cos(at) * far, y = size / 2 + Math.sin(at) * far, grey = roll(0.72, 1.02), warm = roll(0, 1) < 0.3 ? 0.84 : 0.97;
		dot(x + 1, y + 1.2, r + 0.4, 'rgba(24,12,2,0.55)');
		dot(x, y, r, shade([128, 126 * warm + 4, 124 * warm], grey));
		if(r > 1.2) dot(x - 0.5, y - 0.6, r - 1, shade([190, 188 * warm + 4, 184 * warm], grey));
		dot(x - r * 0.35, y - r * 0.4, 0.5, shade([232, 230, 224], grey));
	}
	return canvas;
}

//Dark earth without any growth, with clods in it
function bareEarth(roll){
	var w = 104, h = 80, canvas = canvasOf(w, h), c = canvas.getContext('2d'), pixels = c.createImageData(w, h), dot = brush(c), waves = [], i, x, y;
	for(i = 0; i < 5; i++) waves.push([i + 2, roll(0, 6.3), roll(0.03, 0.1)]);
	for(y = 0; y < h; y++)
		for(x = 0; x < w; x++){
			var dx = (x - w / 2) / (w / 2 - 6), dy = (y - h / 2) / (h / 2 - 6), at = Math.atan2(dy, dx);
			var edge = waves.reduce(function(sum, wave){ return sum + wave[2] * Math.sin(wave[0] * at + wave[1]); }, 0.8) - Math.hypot(dx, dy) + (mix(x * 71 + y * 3571) - 0.5) * 0.09;
			if(edge <= 0) continue;
			var k = (y * w + x) * 4, check = (x + y) & 1;
			pixels.data[k] = check ? 56 : 38;
			pixels.data[k + 1] = check ? 33 : 21;
			pixels.data[k + 2] = check ? 12 : 6;
			pixels.data[k + 3] = 215 * Math.min(1, edge / 0.17);
		}
	c.putImageData(pixels, 0, 0);
	for(i = 0; i < 16; i++){
		var way = roll(0, 6.3), far = Math.sqrt(roll(0, 0.42)), r = roll(0.9, 2.4);
		x = w / 2 + Math.cos(way) * far * w / 2;
		y = h / 2 + Math.sin(way) * far * h / 2;
		dot(x + 1, y + 1, r + 0.3, 'rgba(12,5,0,0.7)');
		dot(x, y, r, '#8a6234');
		dot(x - 0.5, y - 0.6, Math.max(0.5, r - 1), '#b98c50');
	}
	return canvas;
}

//terrain number, how many different ones, and how to paint them. In the order in
//which they lie on each other
var KINDS = [[21, 3, bareEarth], [20, 6, pebbles], [18, 5, leaves], [19, 6, twig], [17, 6, fern], [16, 6, tuft]];

/*
 * Boulders
 */

//Paints a boulder. tiles: [x, y] of its tiles, from 0. seed: any number
function boulder(tiles, seed){
	var cols = 1 + Math.max.apply(null, tiles.map(function(t){ return t[0]; })), rows = 1 + Math.max.apply(null, tiles.map(function(t){ return t[1]; }));
	var EDGE = 10, w = cols * TILE + 2 * EDGE, h = rows * TILE + 2 * EDGE, x, y, i, roll = dice(seed);
	function has(tx, ty){ return tiles.some(function(t){ return t[0] === tx && t[1] === ty; }); }
	//Tiles and what is between them, as boxes from middle to middle. Closer
	//together than they are, which makes everything rounder
	var boxes = [], PULL = 0.74, mx = w / 2, my = h / 2;
	tiles.forEach(function(t){
		var right = has(t[0] + 1, t[1]), down = has(t[0], t[1] + 1), step = TILE * PULL;
		var px = mx + ((t[0] + 0.5) * TILE + EDGE - mx) * PULL, py = my + ((t[1] + 0.5) * TILE + EDGE - my) * PULL;
		boxes.push([px, py, 0, 0]);
		if(right) boxes.push([px, py, step, 0]);
		if(down) boxes.push([px, py, 0, step]);
		if(right && down && has(t[0] + 1, t[1] + 1)) boxes.push([px, py, step, step]);
	});
	//dents, from -1 to 1: random heights every so many pixels, with smooth ground between them
	function dents(px, py, size, salt){
		px /= size;
		py /= size;
		var ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy;
		function height(dx, dy){ return mix((ix + dx) * 374761 + (iy + dy) * 668265 + seed * 31 + salt); }
		fx *= fx * (3 - 2 * fx);
		fy *= fy * (3 - 2 * fy);
		return 2 * ((height(0, 0) * (1 - fx) + height(1, 0) * fx) * (1 - fy) + (height(0, 1) * (1 - fx) + height(1, 1) * fx) * fy) - 1;
	}
	//One smooth hill over all of the boxes. The stone begins at a certain height
	var FOOT = 0.62, high = new Float32Array(w * h), deep = new Uint8Array(w * h);
	//how much each box adds goes down with the distance: first sideways, then up and down
	function slope(long, from, more){
		var out = new Float64Array(long);
		for(var k = 0; k < long; k++){
			var d = k + 0.5 - from;
			d -= Math.max(0, Math.min(more, d));
			out[k] = Math.exp(-d * d / 260);
		}
		return out;
	}
	var wides = boxes.map(function(b){ return slope(w, b[0], b[2]); }), highs = boxes.map(function(b){ return slope(h, b[1], b[3]); });
	for(y = 0; y < h; y++)
		for(x = 0; x < w; x++){
			var sum = 0;
			for(i = 0; i < boxes.length; i++) sum += wides[i][x] * highs[i][y];
			if(sum <= FOOT / 1.17) continue;		//too low, whatever the dents do
			i = y * w + x;
			sum *= 1 + 0.17 * dents(x, y, 17, 1);
			if(sum <= FOOT) continue;
			var up = 1 - Math.pow(FOOT / sum, 0.5);
			deep[i] = 2;
			high[i] = 36 * Math.sqrt(1 - (1 - up) * (1 - up)) + 1.5 * dents(x, y, 13, 2) + 0.7 * dents(x, y, 6, 3);
		}
	for(i = w; i < w * h - w; i++)		//its edge
		if(deep[i] && !(deep[i - 1] && deep[i + 1] && deep[i - w] && deep[i + w])) deep[i] = 1;
	//grey ones like the team's rocks, and now and then one of sandstone
	var sand = roll(0, 1) < 0.25, tones = sand ? [[70, 54, 34], [112, 90, 58], [150, 125, 84], [180, 155, 110], [204, 182, 138], [224, 206, 168]]
		: [[58, 56, 58], [98, 96, 98], [134, 133, 134], [164, 163, 164], [193, 192, 192], [222, 222, 220]];
	var canvas = canvasOf(w, h), c = canvas.getContext('2d'), pixels = c.createImageData(w, h);
	for(y = 0; y < h; y++)
		for(x = 0; x < w; x++){
			i = y * w + x;
			var k = i * 4;
			if(deep[i]){
				var nx = high[i - 1] - high[i + 1], ny = high[i - w] - high[i + w], light = (-0.5 * nx - 0.78 * ny + 0.72) / Math.sqrt(nx * nx + ny * ny + 4) * 2;
				var grain = mix(x * 193 + y * 6151 + seed), tone = 1.55 + light * 2.4 + (grain - 0.5) * 0.7 + ((x + y) & 1 ? 0.2 : -0.2);
				if(grain > 0.985) tone -= 1.3;		//a pit in the stone
				if(deep[i] === 1) tone = Math.min(tone, 1.2);
				tone = Math.max(0, Math.min(5, tone));
				var low = Math.floor(tone), over = Math.min(5, low + 1);
				for(var rgb = 0; rgb < 3; rgb++) pixels.data[k + rgb] = tones[low][rgb] + (tones[over][rgb] - tones[low][rgb]) * (tone - low);
				pixels.data[k + 3] = 255;
			}
		}
	c.putImageData(pixels, 0, 0);
	//the shadow of a boulder is wide, and soft at its end
	return {canvas: shadow(shadow(shadow(canvas, 1, 2, 0.5), 2, 2, 0.3), 1, 1, 0.22), edge: EDGE};
}

/*
 * Putting it together
 */

function at(terrain, x, y){ return x < 0 || y < 0 || x >= W || y >= H ? -1 : terrain[y * W + x]; }

//how green the ground of a tile is, from 0 to 1. Tiles with something on them
//are like those around them
function green(terrain, x, y){
	var sum = 0, count = 0;
	for(var dy = -1; dy <= 1; dy++)
		for(var dx = -1; dx <= 1; dx++){
			var t = at(terrain, x + dx, y + dy);
			if(t < 0 || t >= Sim.GROUNDS) continue;
			sum += t === 0 || t === 2 ? 1 : 0;
			count++;
		}
	return count ? sum / count : 0.5;
}

//The ground of the tiles from x0, y0 to x1, y1. All in one picture: one for each
//tile takes several times as long.
function paintSoil(c, terrain, x0, y0, x1, y1){
	var wide = (x1 - x0 + 1) * TILE, pixels = c.createImageData(wide, (y1 - y0 + 1) * TILE), data = pixels.data;
	var bare = sheets[0], grown = sheets[1], dots = new Uint32Array(data.buffer), bare_dots = new Uint32Array(bare.buffer), grown_dots = new Uint32Array(grown.buffer);
	var greens = [], across = x1 - x0 + 3, corners = [], part = new Float64Array(64), sway = [], x, y, i, px, py;
	for(x = x0; x <= x1; x++)
		for(px = 2; px < TILE; px += 4) sway.push(2 * Math.sin((x * TILE + px) * 0.019));
	for(y = y0 - 1; y <= y1 + 1; y++)
		for(x = x0 - 1; x <= x1 + 1; x++) greens.push(green(terrain, x, y));
	for(y = y0; y <= y1; y++)
		for(x = x0; x <= x1; x++){
			for(i = 0; i < 9; i++) corners[i] = greens[(y - y0 + Math.floor(i / 3)) * across + x - x0 + i % 3];
			//how green it is changes slowly: once for every 4 by 4 pixels is enough
			i = 0;
			for(py = 2; py < TILE; py += 4){
				var up = 2 * Math.sin((y * TILE + py) * 0.023);
				for(px = 2; px < TILE; px += 4){
					//between the middles of four tiles
					var fx = (px + 0.5) / TILE + 0.5, fy = (py + 0.5) / TILE + 0.5, ix = Math.floor(fx), iy = Math.floor(fy), k = iy * 3 + ix;
					fx -= ix;
					fy -= iy;
					var much = (corners[k] * (1 - fx) + corners[k + 1 > 8 ? 8 : k + 1] * fx) * (1 - fy) + (corners[Math.min(8, k + 3)] * (1 - fx) + corners[Math.min(8, k + 4)] * fx) * fy;
					//and not the same everywhere
					much += 0.16 * Math.sin((x * TILE + px) * 0.071 + up) + 0.16 * Math.sin((y * TILE + py) * 0.083 + sway[(x - x0) * 8 + (px >> 2)]);
					part[i++] = Math.max(0, Math.min(1, (much - 0.2) * 1.5));
				}
			}
			for(py = 0; py < TILE; py++){
				var from = (y % SHEET * TILE + py) * SHEET * TILE + x % SHEET * TILE, to = ((y - y0) * TILE + py) * wide + (x - x0) * TILE;
				for(px = 0; px < TILE; px += 4, from += 4, to += 4){
					much = part[(py >> 2) * 8 + (px >> 2)];
					if(much === 0 || much === 1){		//no need to mix
						var only = much ? grown_dots : bare_dots;
						for(i = 0; i < 4; i++) dots[to + i] = only[from + i];
					} else {
						mixDots(data, to * 4, bare, grown, from * 4, much);
					}
				}
			}
		}
	c.putImageData(pixels, x0 * TILE, y0 * TILE);
}

//four dots next to each other
function mixDots(data, to, bare, grown, from, much){
	for(var end = to + 16; to < end; to += 4, from += 4){
		data[to] = bare[from] + (grown[from] - bare[from]) * much;
		data[to + 1] = bare[from + 1] + (grown[from + 1] - bare[from + 1]) * much;
		data[to + 2] = bare[from + 2] + (grown[from + 2] - bare[from + 2]) * much;
		data[to + 3] = 255;
	}
}

//the tiles of the boulder that a tile is a part of, the first one first
function wholeBoulder(terrain, start){
	var tiles = [start];
	for(var k = 0; k < tiles.length; k++)
		for(var dy = -1; dy <= 1; dy++)
			for(var dx = -1; dx <= 1; dx++){
				var x = tiles[k] % W + dx, y = Math.floor(tiles[k] / W) + dy;
				if(at(terrain, x, y) === Sim.BOULDER && tiles.indexOf(y * W + x) < 0) tiles.push(y * W + x);
			}
	return tiles.sort(function(a, b){ return a - b; });
}

//Draws all of the boulder that a tile is a part of, and returns its tiles.
Ground.drawBoulder = function(c, terrain, start){
	var tiles = wholeBoulder(terrain, start), key = tiles.join(), one = boulders[key];
	if(!one){
		var left = Math.min.apply(null, tiles.map(function(tile){ return tile % W; })), top = Math.floor(tiles[0] / W);
		one = boulders[key] = boulder(tiles.map(function(tile){ return [tile % W - left, Math.floor(tile / W) - top]; }), tiles[0] * 31 + tiles.length);
		one.x = left * TILE - one.edge;
		one.y = top * TILE - one.edge;
	}
	c.drawImage(one.canvas, one.x, one.y);
	return tiles;
};

//Paints the tiles from x0, y0 to x1, y1 of the yard, with everything that lies
//on them or reaches into them.
Ground.paint = function(c, terrain, x0, y0, x1, y1){
	var x, y, list = [], done = {};
	c.save();
	c.beginPath();
	c.rect(x0 * TILE, y0 * TILE, (x1 - x0 + 1) * TILE, (y1 - y0 + 1) * TILE);
	c.clip();
	paintSoil(c, terrain, x0, y0, x1, y1);
	for(y = Math.max(0, y0 - FAR); y <= Math.min(H - 1, y1 + FAR); y++)
		for(x = Math.max(0, x0 - FAR); x <= Math.min(W - 1, x1 + FAR); x++) list.push([x, y, at(terrain, x, y), y * W + x]);
	//small holes and craters, but not so many that the ground looks like a sieve
	list.forEach(function(it){
		if(it[2] < 0 || it[2] >= Sim.BOULDER || it[2] < 2 || it[2] === 3 || it[2] === 5) return;
		if(it[2] < Sim.GROUNDS && mix(it[3] + 31) > (it[2] === 4 ? 0.25 : 0.12)) return;
		if(it[0] < x0 || it[0] > x1 || it[1] < y0 || it[1] > y1) return;
		c.drawImage(soft[it[2]], it[0] * TILE, it[1] * TILE);
	});
	KINDS.forEach(function(kind){
		list.forEach(function(it){
			if(it[2] !== kind[0]) return;
			var all = sprites[kind[0]], sprite = all[Math.floor(mix(it[3] + 977) * all.length)];
			var dx = Math.round((mix(it[3] + 5) - 0.5) * 10), dy = Math.round((mix(it[3] + 9) - 0.5) * 10);
			c.drawImage(sprite, it[0] * TILE + TILE / 2 - sprite.width / 2 + dx, it[1] * TILE + TILE / 2 - sprite.height / 2 + dy);
		});
	});
	//the small rocks once more, or leaves would lie on them
	list.forEach(function(it){
		if(Ground.rocks[it[2]]) c.drawImage(Ground.rocks[it[2]], it[0] * TILE, it[1] * TILE);
	});
	list.forEach(function(it){
		if(it[2] !== Sim.BOULDER || done[it[3]]) return;
		Ground.drawBoulder(c, terrain, it[3]).forEach(function(tile){ done[tile] = true; });
	});
	c.restore();
};

//how far a change can be seen
Ground.FAR = FAR;

root.Ground = Ground;

})(this);
