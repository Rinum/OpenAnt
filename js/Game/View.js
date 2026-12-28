/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * Draws the world and moves the camera. It only knows snapshots, so it does not
 * matter whether the game runs here or in somebody else's browser.
 */
(function(root){

var W = Sim.W, H = Sim.H, TILE = Sim.TILE, LAYER = Sim.LAYER;
var MIN_ZOOM = 0.5, MAX_ZOOM = 2.5;
var COLORS = ['#111', '#c22'];

//the part of the world each view can show, in pixels
var VIEWS = {
	surface: {x: 0, y: 0, w: W * TILE, h: H * TILE},
	black: {x: 0, y: H * TILE, w: W / 2 * TILE, h: H * TILE},
	red: {x: W / 2 * TILE, y: H * TILE, w: W / 2 * TILE, h: H * TILE}
};

var SKY = 2 * TILE;		//over a nest: shows where the way out is, and leads there

/*
 * Images
 */

//its pixels are going to be read: that is slow when they are on the graphics card
function canvasOf(image){
	var canvas = document.createElement('canvas');
	canvas.width = image.width;
	canvas.height = image.height;
	canvas.getContext('2d', {willReadFrequently: true}).drawImage(image, 0, 0);
	return canvas;
}

//A copy of an image with change(r, g, b, a, inner) applied to every pixel. It
//returns the new pixel as [r, g, b, a]. inner: all four neighbors are solid.
function repaint(image, change){
	var canvas = canvasOf(image), context = canvas.getContext('2d');
	var pixels;
	try {
		pixels = context.getImageData(0, 0, canvas.width, canvas.height);
	} catch(e){
		return null;	//opened as a file: the browser does not let us look
	}
	var data = pixels.data, w = canvas.width, h = canvas.height, x, y, k;
	//which pixels are solid, with an empty row around them
	var line = w + 2, solid = new Uint8Array(line * (h + 2));
	for(y = 0; y < h; y++)
		for(x = 0; x < w; x++) solid[(y + 1) * line + x + 1] = data[(y * w + x) * 4 + 3] > 100 ? 1 : 0;
	for(y = 0; y < h; y++)
		for(x = 0; x < w; x++){
			var s = (y + 1) * line + x + 1, around = solid[s - 1] + solid[s + 1] + solid[s - line] + solid[s + line];
			k = (y * w + x) * 4;
			var out = change(data[k], data[k + 1], data[k + 2], data[k + 3], around === 4, !solid[s] && around > 0);
			data[k] = out[0];
			data[k + 1] = out[1];
			data[k + 2] = out[2];
			data[k + 3] = out[3];
		}
	context.putImageData(pixels, 0, 0);
	return canvas;
}

//A rock without the ground of its tile, to draw over the edge of a hole: the
//grey pixels that lie together, and the shadow that touches them.
function cutRock(image){
	var kinds = [], keep = [], i = -1;
	//2: stone, 1: shadow, 0: ground
	if(!repaint(image, function(r, g, b, a){
		var most = Math.max(r, g, b), grey = most - Math.min(r, g, b) <= 22;
		kinds.push(grey && most >= 60 ? 2 : grey || most < 68 ? 1 : 0);
		return [r, g, b, a];
	})) return null;
	//everything of at least this kind that hangs together with a pixel
	function patch(start, kind){
		var found = [start], seen = {};
		seen[start] = true;
		for(var k = 0; k < found.length; k++){
			var x = found[k] % image.width;
			[x ? -1 : 0, x < image.width - 1 ? 1 : 0, -image.width, image.width].forEach(function(step){
				var next = found[k] + step;
				if(seen[next] || !(kinds[next] >= kind)) return;
				seen[next] = true;
				found.push(next);
			});
		}
		return found;
	}
	kinds.forEach(function(kind, start){
		if(kind < 2 || keep[start] || patch(start, 2).length < 12) return;		//too small: a grain of sand
		patch(start, 1).forEach(function(k){ keep[k] = true; });
	});
	return repaint(image, function(r, g, b, a){ return keep[++i] ? [r, g, b, a] : [0, 0, 0, 0]; });
}

//There is art for black and yellow ants. The rest is made from it. Returns the
//steps to do that, for Loading.
View.prepare = function(images){
	return [function(){
		images.red = repaint(images.black, function(r, g, b, a, inner){
			return a < 100 ? [0, 0, 0, 0] : inner ? [205, 45, 30, 255] : [95, 15, 10, 255];
		}) || images.black;
		//black ants can not be seen in a dark tunnel without an outline
		images.black_under = repaint(images.black, function(r, g, b, a, inner, near){
			return near ? [150, 115, 75, 150] : a < 100 ? [0, 0, 0, 0] : inner ? [38, 36, 40, 255] : [8, 8, 8, 255];
		}) || images.black;
		images.orange = repaint(images.yellow, function(r, g, b, a){
			return [Math.min(255, r * 1.15 + 20), g * 0.55, b * 0.35, a];
		}) || images.yellow;
	}, function(){
		var rocks = {};
		for(var t = Sim.GROUNDS + Sim.PLANTS; images['t' + t]; t++) rocks[t] = images['rock' + t] = cutRock(images['t' + t]);
		Ground.prepare(images, rocks);
	}, function(){
		Food.prepare();
		Spider.prepare(images.spider);
		Critters.prepare();
	}, function(){
		Mower.prepare();
	}, function(){
		Ants.prepare(images.yellow);
		Soil.prepare(images);
	}];
};

/*
 * The view
 */

function View(parent, images){
	this.parent = parent;
	this.images = images;
	this.canvas = document.createElement('canvas');
	this.canvas.className = 'world';
	this.canvas.tabIndex = 0;
	this.canvas.setAttribute('aria-label', 'The game');
	this.context = this.canvas.getContext('2d');
	this.ahead = null;		//online, for a guest: see Ahead.js
	parent.appendChild(this.canvas);
	//asking for the size in every frame makes the browser lay out the page again
	var view = this;
	this.fits = false;
	if(window.ResizeObserver) new ResizeObserver(function(){ view.fits = false; }).observe(parent);
	this.reset();
	this.resize();
}

View.prototype.reset = function(){
	this.now = null;		//the newest snapshot
	this.ants = {};			//by id, with their last place in px and py
	this.terrain = null;
	this.entrances = [];
	this.food = [];			//[tile, pieces]
	this.scent = [];
	this.dead = [];			//lie around for a while
	this.bugs = [];
	this.level = 0;			//rows of water, with fractions
	this.house = false;
	this.show_scent = false;
	this.arrived = 0;
	this.interval = 50;
	this.view = 'surface';
	this.zoom = 1;
	this.x = this.y = 0;	//world pixel in the middle of the screen
	this.waits = 0;			//from when on to follow again, see expect
	this.follow = true;
	this.exchange = false;
	this.map_stale = true;
};

View.prototype.resize = function(){
	if(this.fits) return;
	this.fits = !!window.ResizeObserver;
	var w = this.parent.clientWidth, h = this.parent.clientHeight;
	if(this.canvas.width !== w || this.canvas.height !== h){
		this.canvas.width = w;
		this.canvas.height = h;
	}
};

//span: how many milliseconds everything has to get there, when that is known
View.prototype.take = function(snapshot, time, span){
	var first = !this.now, moved = this.positions(time), old = this.ants, view = this;
	if(first || snapshot.tick < this.now.tick || snapshot.tick > this.now.tick + 200){
		old = {};
		this.dead = [];
		this.bugs = [];
	}
	if(span)
		this.interval = span;
	else if(!first)
		this.interval = Math.max(40, Math.min(600, this.interval * 0.8 + (time - this.arrived) * 0.2));
	this.arrived = time;
	this.now = snapshot;
	this.ants = {};
	Sim.unpack(snapshot.ants).forEach(function(ant){
		var was = old[ant.id] && moved[ant.id];
		//walking is smooth, going through an entrance is not
		var near = was && Math.abs(was[0] - ant.x) < 3 * TILE && Math.abs(was[1] - ant.y) < 3 * TILE;
		ant.px = near ? was[0] : ant.x;
		ant.py = near ? was[1] : ant.y;
		if(near) Ants.keep(ant, old[ant.id]);
		view.ants[ant.id] = ant;
	});
	for(var id in old)
		if(!this.ants[id] && moved[id][1] < H * TILE - TILE / 2)		//those in the nests are in the snapshot
			this.dead.push({x: moved[id][0], y: moved[id][1], ant: old[id], time: time});
	while(this.dead.length > 120) this.dead.shift();
	var before = this.bugs, places = moved.bugs || [];
	this.bugs = (snapshot.bugs || []).map(function(row, i){
		var bug = {x: row[0], y: row[1], dir: row[2], kind: row[3], busy: row[4], px: row[0], py: row[1]}, was = places[i];
		if(was && before[i] && before[i].kind === bug.kind && Math.abs(was[0] - bug.x) < 2 * TILE && Math.abs(was[1] - bug.y) < 2 * TILE){
			bug.px = was[0];
			bug.py = was[1];
		}
		return bug;
	});
	var spider = snapshot.spider;
	if(spider){
		var last = this.spider;
		this.spider = {x: spider[0], y: spider[1], dir: spider[2], rest: spider[3], px: spider[0], py: spider[1]};
		if(last && moved.spider && Math.abs(moved.spider[0] - spider[0]) < 3 * TILE && Math.abs(moved.spider[1] - spider[1]) < 3 * TILE){
			this.spider.px = moved.spider[0];
			this.spider.py = moved.spider[1];
			Ants.keep(this.spider, last);
		}
	} else {
		this.spider = null;
	}
	if(snapshot.terrain){
		this.terrain = Sim.terrainOf(snapshot.terrain);
		this.entrances = snapshot.entrances;
		if(this.house !== !!snapshot.house) this.painted = null;
		this.house = !!snapshot.house;
		this.paintGround();
	}
	if(snapshot.food) this.food = Sim.piles(snapshot.food);
	if(snapshot.scent) this.scent = snapshot.scent;

	//Go where the yellow ant goes. When it goes through an entrance in front of
	//our eyes we always go along, even if the mouse has scrolled a little.
	var me = snapshot.you, place = me && this.placeOf(me.at);
	if(me && this.me === me.id && place !== this.place && this.place === this.view)
		this.follow = true;
	if(me && this.follow && (first || place !== this.view))
		this.look(place, me.at);
	this.me = me ? me.id : -1;
	this.place = place;
	if(this.ahead && me && this.ants[me.id]) this.ahead.settle(snapshot, [this.ants[me.id].x, this.ants[me.id].y], time);
};

//All of the ground is one picture: tiles drawn one by one can show lines between
//them. There are smaller copies for a far view, where the fine dots of the tiles
//would turn into stripes and checks. Only what changed is painted again.
View.prototype.paintGround = function(){
	if(!this.grounds){
		this.grounds = [1, 0.5, 0.25].map(function(scale){
			var canvas = document.createElement('canvas');
			canvas.width = W * TILE * scale;
			canvas.height = 2 * H * TILE * scale;
			return {scale: scale, canvas: canvas, context: canvas.getContext('2d')};
		});
	}
	if(!this.dug){
		//everything that is dug in the nests, in black: the water fills it
		this.dug = document.createElement('canvas');
		this.dug.width = W * TILE;
		this.dug.height = H * TILE;
	}
	this.painted = this.painted || [];
	var terrain = this.terrain, dug = this.dug.getContext('2d'), big = this.grounds[0], changed = [], yard = [];
	function isDug(x, y){ return x >= 0 && x < W && y < H && !!terrain[LAYER + y * W + x]; }
	for(var i = 0; i < terrain.length; i++){
		var t = terrain[i], tx = i % W, ty = Math.floor(i / W);
		if(i >= LAYER){		//what a tunnel looks like depends on the tiles around it
			t = 0;
			for(var k = 0; k < 9; k++) if(ty - H + Math.floor(k / 3) > 0 && isDug(tx - 1 + k % 3, ty - H - 1 + Math.floor(k / 3))) t |= 1 << k;
		}
		if(this.painted[i] === t) continue;
		this.painted[i] = t;
		if(i < LAYER && !this.house){
			yard.push([tx, ty]);
			continue;
		}
		if(i < LAYER) big.context.drawImage(Critters.floor(t, tx, ty), tx * TILE, ty * TILE, TILE, TILE);
		else Soil.paint(isDug, tx, ty - H, H, big.context, tx * TILE, ty * TILE, dug);
		changed.push([tx, ty]);
	}
	//Plants and boulders reach over the edge of their tiles
	if(yard.length > 40){
		Ground.paint(big.context, terrain, 0, 0, W - 1, H - 1);
		for(i = 0; i < LAYER; i++) changed.push([i % W, Math.floor(i / W)]);
	} else if(yard.length){
		var fresh = {};
		yard.forEach(function(at){
			var x0 = Math.max(0, at[0] - Ground.FAR), x1 = Math.min(W - 1, at[0] + Ground.FAR), y0 = Math.max(0, at[1] - Ground.FAR), y1 = Math.min(H - 1, at[1] + Ground.FAR);
			Ground.paint(big.context, terrain, x0, y0, x1, y1);
			for(var y = y0; y <= y1; y++) for(var x = x0; x <= x1; x++) if(!fresh[y * W + x]) fresh[y * W + x] = changed.push([x, y]);
		});
	}
	//Half the size of the one before, so every dot is the average of four. All at
	//the end: taking turns with the painting is slow
	for(var n = 1; n < 3; n++){
		var to = TILE * this.grounds[n].scale, from = this.grounds[n - 1].canvas, small = this.grounds[n].context;
		if(changed.length > 200) small.drawImage(from, 0, 0, from.width, from.height, 0, 0, from.width / 2, from.height / 2);
		else changed.forEach(function(at){ small.drawImage(from, at[0] * to * 2, at[1] * to * 2, to * 2, to * 2, at[0] * to, at[1] * to, to, to); });
	}
};

View.prototype.placeOf = function(tile){
	return tile < LAYER ? 'surface' : tile % W < W / 2 ? 'black' : 'red';
};

//where everything is drawn at this moment, between the last two snapshots
View.prototype.positions = function(time){
	var part = Math.max(0, Math.min(1, (time - this.arrived) / this.interval)), out = {};
	for(var id in this.ants){
		var ant = this.ants[id];
		out[id] = [ant.px + (ant.x - ant.px) * part, ant.py + (ant.y - ant.py) * part];
	}
	var me = this.ahead && this.now && this.now.you;
	if(me && out[me.id]) out[me.id] = this.ahead.place(me.id, out[me.id], time);
	var s = this.spider;
	if(s) out.spider = [s.px + (s.x - s.px) * part, s.py + (s.y - s.py) * part];
	out.bugs = this.bugs.map(function(bug){
		return [bug.px + (bug.x - bug.px) * part, bug.py + (bug.y - bug.py) * part];
	});
	//the time in the game that belongs to this picture
	if(this.now) out.tick = this.now.tick - (1 - part) * this.interval * Sim.TPS / 1000;
	return out;
};

/*
 * Camera
 */

View.prototype.look = function(view, tile){
	this.view = view;
	this.waits = 0;
	if(tile !== undefined && tile >= 0){
		this.x = (tile % W + 0.5) * TILE;
		this.y = (Math.floor(tile / W) + 0.5) * TILE;
	}
	this.keepInside();
};

//After an order to the yellow ant. When somebody has moved the map away from it,
//the map stays, or it would slip away under the finger before the second click.
//It goes along again once the ant walks into the picture.
View.prototype.expect = function(){
	if(!this.follow) this.waits = performance.now() + 600;
};

View.prototype.sees = function(place){
	var half_w = this.canvas.width / 2 / this.zoom - TILE, half_h = this.canvas.height / 2 / this.zoom - TILE;
	return this.place === this.view && Math.abs(place[0] + TILE / 2 - this.x) < half_w && Math.abs(place[1] + TILE / 2 - this.y) < half_h;
};

View.prototype.keepInside = function(){
	var area = VIEWS[this.view];
	var half_w = this.canvas.width / 2 / this.zoom, half_h = this.canvas.height / 2 / this.zoom;
	if(this.view !== 'surface') area = {x: area.x, y: area.y - SKY, w: area.w, h: area.h + SKY};
	this.x = area.w <= 2 * half_w ? area.x + area.w / 2 : Math.max(area.x + half_w, Math.min(area.x + area.w - half_w, this.x));
	this.y = area.h <= 2 * half_h ? area.y + area.h / 2 : Math.max(area.y + half_h, Math.min(area.y + area.h - half_h, this.y));
};

View.prototype.scroll = function(dx, dy){
	var x = this.x, y = this.y;
	this.x += dx / this.zoom;
	this.y += dy / this.zoom;
	this.keepInside();
	if(this.x === x && this.y === y) return;		//at the edge already
	this.follow = false;
	this.waits = 0;
};

//zooms around a point on the screen, which stays where it is
View.prototype.zoomTo = function(zoom, sx, sy){
	var before = this.toWorld(sx, sy);
	this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
	var after = this.toWorld(sx, sy);
	this.x += before.x - after.x;
	this.y += before.y - after.y;
	this.keepInside();
};

//the whole surface at once
View.prototype.overview = function(){
	this.follow = false;
	this.zoom = Math.max(0.2, Math.min(this.canvas.width / (W * TILE), this.canvas.height / (H * TILE)));
	this.look('surface', LAYER / 2 + W / 2);
};

//Where the world begins on the screen, along one side of it. In whole pixels, or
//lines show between the tiles. And in steps of two dots of the art: the ground is
//a fine checkerboard, and after an odd step every light dot is where a dark one
//was, so the ground would flicker while the map moves.
View.prototype.corner = function(middle, size, start, length){
	var at = size / 2 - middle * this.zoom, step = 2 * this.zoom;
	var most = -start * this.zoom, least = size - (start + length) * this.zoom;
	if(this.zoom < 0.75 || most - least < 2 * step) return Math.round(at);		//from afar the dots are gone
	var n = Math.round(at / step);
	if(n * step > most + 0.01) n--;		//nothing next to the world comes into the picture
	if(n * step < least - 0.01) n++;
	return Math.round(n * step);
};

View.prototype.toWorld = function(sx, sy){
	return {
		x: this.x + (sx - this.canvas.width / 2) / this.zoom,
		y: this.y + (sy - this.canvas.height / 2) / this.zoom
	};
};

//the tile under a point on the screen, or -1 outside of this view
View.prototype.tileAt = function(sx, sy){
	var p = this.toWorld(sx, sy), area = VIEWS[this.view];
	if(p.x < area.x || p.y < area.y || p.x >= area.x + area.w || p.y >= area.y + area.h)
		return -1;
	return Math.floor(p.y / TILE) * W + Math.floor(p.x / TILE);
};

//the closest ant of our own side to a point on the screen
View.prototype.ownAntAt = function(sx, sy){
	var side = this.now.side;
	return this.antAt(sx, sy, 40, function(ant){ return ant.side === side && ant.role !== 1; });
};

//The closest ant to a point on the screen, no more than so many pixels of the
//world away. only(ant) can rule ants out.
View.prototype.inSky = function(sx, sy){
	return this.view !== 'surface' && this.toWorld(sx, sy).y < VIEWS[this.view].y;
};

View.prototype.antAt = function(sx, sy, distance, only){
	var p = this.toWorld(sx, sy), at = this.positions(performance.now()), best = null, area = VIEWS[this.view];
	for(var id in this.ants){
		var ant = this.ants[id];
		if(at[id][1] + TILE / 2 < area.y || at[id][1] + TILE / 2 >= area.y + area.h) continue;
		if(only && !only(ant)) continue;
		var d = Math.hypot(at[id][0] + TILE / 2 - p.x, at[id][1] + TILE / 2 - p.y);
		if(d < distance){
			distance = d;
			best = ant;
		}
	}
	return best;
};

//The name of the creature at a point on the screen, or null
View.prototype.creatureAt = function(sx, sy){
	if(this.view !== 'surface') return null;
	var p = this.toWorld(sx, sy), at = this.positions(performance.now()), found = null;
	function near(place, reach){ return Math.hypot(place[0] + TILE / 2 - p.x, place[1] + TILE / 2 - p.y) < reach; }
	this.bugs.forEach(function(bug, i){
		if(near(at.bugs[i], bug.kind === Sim.ANT_LION ? 44 : 28)) found = ['', 'caterpillar', 'sowbug', 'antlion'][bug.kind];
	});
	return this.spider && near(at.spider, 40) ? 'spider' : found;
};

/*
 * Drawing
 */

View.prototype.render = function(){
	this.resize();
	if(!this.now || !this.terrain)
		return;
	var c = this.context, time = performance.now(), at = this.positions(time), images = this.images;
	var me = this.now.you, view = this, area = VIEWS[this.view], i, x, y;

	if(me && this.waits && time > this.waits && at[me.id] && this.sees(at[me.id])){
		this.waits = 0;
		this.follow = true;
	}
	if(me && this.follow && at[me.id]){
		this.x += (at[me.id][0] + TILE / 2 - this.x) * 0.12;
		this.y += (at[me.id][1] + TILE / 2 - this.y) * 0.12;
	}
	this.keepInside();

	//the water rises and falls smoothly, also between two rows
	var seconds = Math.min(200, time - (this.drawn_at || time)) / 1000;
	var most = seconds * Sim.TPS / Sim.RISE * 1.3, rows = this.now.water - this.level;
	this.drawn_at = time;
	this.level = Math.abs(rows) > 2 ? this.now.water : this.level + Math.max(-most, Math.min(most, rows));

	c.setTransform(1, 0, 0, 1, 0, 0);
	c.fillStyle = '#1b120b';
	c.fillRect(0, 0, this.canvas.width, this.canvas.height);
	if(this.spider) Ants.turn(this.spider, at.spider, seconds * 20);
	var turned = this.ahead && me && this.ants[me.id] ? this.ahead.direction(me.id, time) : -1;
	if(turned >= 0) this.ants[me.id].dir = turned;
	for(i in this.ants) at[i] = Ants.move(this.ants[i], at[i], seconds, this.view !== 'surface');

	var sky = this.view === 'surface' ? 0 : SKY;
	var left = this.corner(this.x, this.canvas.width, area.x, area.w), top = this.corner(this.y, this.canvas.height, area.y - sky, area.h + sky);
	c.setTransform(this.zoom, 0, 0, this.zoom, left, top);

	var from = {x: -left / this.zoom, y: -top / this.zoom};
	var to = {x: from.x + this.canvas.width / this.zoom, y: from.y + this.canvas.height / this.zoom};
	var x0 = Math.max(area.x / TILE, Math.floor(from.x / TILE)), x1 = Math.min((area.x + area.w) / TILE - 1, Math.floor(to.x / TILE));
	var y0 = Math.max(area.y / TILE, Math.floor(from.y / TILE)), y1 = Math.min((area.y + area.h) / TILE - 1, Math.floor(to.y / TILE));
	function visible(px, py, margin){
		return px > (x0 - margin) * TILE && px < (x1 + margin) * TILE && py > (y0 - margin) * TILE && py < (y1 + margin) * TILE
			&& px >= area.x - TILE && px < area.x + area.w && py >= area.y - TILE / 2 && py < area.y + area.h;
	}

	var ground = this.grounds[this.zoom >= 0.75 ? 0 : this.zoom >= 0.375 ? 1 : 2], k = ground.scale;
	c.imageSmoothingEnabled = this.zoom < 2 && this.zoom !== 1;
	c.drawImage(ground.canvas, area.x * k, area.y * k, area.w * k, area.h * k, area.x, area.y, area.w, area.h);
	c.imageSmoothingEnabled = this.zoom < 1;		//big pixels when close

	if(this.view === 'surface')
		this.bugs.forEach(function(bug){
			if(bug.kind === Sim.ANT_LION) Critters.drawPit(c, bug, bug.x + TILE / 2, bug.y + TILE / 2, time);
		});

	//yellow: the way to food. Red: alarm
	if(this.view === 'surface' && (this.show_scent || this.now.alarm)){
		for(i = 0; i < this.scent.length; i += 2){
			c.fillStyle = this.scent[i + 1] < 0 ? '#ff3b20' : '#ffe14d';
			c.globalAlpha = Math.min(0.55, 0.08 + Math.abs(this.scent[i + 1]) / 350);
			c.fillRect(this.scent[i] % W * TILE, Math.floor(this.scent[i] / W) * TILE, TILE, TILE);
		}
		c.globalAlpha = 1;
	}

	if(this.view !== 'surface' && from.y < area.y) this.drawSky(from, to);

	//grass on top of the nest, to show where the way out is
	if(this.view !== 'surface' && y0 * TILE <= area.y)
		for(x = x0; x <= x1; x++){
			if(this.terrain[H * W + x]) continue;
			c.fillStyle = '#4d6b22';
			c.fillRect(x * TILE, area.y, TILE, 5);
			c.fillStyle = '#6d8f35';
			for(i = 0; i < 6; i++) c.fillRect(x * TILE + i * 5.5 + 1, area.y + 4, 2, 2 + (x * 7 + i * 5) % 5);
		}

	this.entrances.forEach(function(e){
		if(view.view === 'surface'){
			var ex = e[1] % W * TILE, ey = Math.floor(e[1] / W) * TILE;
			c.drawImage(images.nest, ex - TILE, ey - TILE, 3 * TILE, 3 * TILE);
			c.strokeStyle = COLORS[e[0]];
			c.lineWidth = 3;
			c.globalAlpha = 0.7;
			c.beginPath();
			c.arc(ex + TILE / 2, ey + TILE / 2, 20, 0, 2 * Math.PI);
			c.stroke();
			c.globalAlpha = 1;
		} else if(view.placeOf(e[2]) === view.view){
			//daylight falls in
			var bx = e[2] % W * TILE + TILE / 2, by = Math.floor(e[2] / W) * TILE;
			var beam = view.beam = view.beam || document.createElement('canvas'), b = beam.getContext('2d');
			beam.width = 2 * TILE;		//this empties it as well
			beam.height = 2 * TILE;
			b.drawImage(view.dug, bx - TILE, by - LAYER / W * TILE, 2 * TILE, 2 * TILE, 0, 0, 2 * TILE, 2 * TILE);
			var light = b.createLinearGradient(0, 0, 0, TILE * 1.7);
			light.addColorStop(0, 'rgba(190,225,255,0.75)');
			light.addColorStop(1, 'rgba(190,225,255,0)');
			b.globalCompositeOperation = 'source-in';
			b.fillStyle = light;
			b.fillRect(0, 0, 2 * TILE, 2 * TILE);
			c.drawImage(beam, bx - TILE, by);
		}
	});
	//A hole is wider than its tile: the rocks on it and around it lie on top
	if(this.view === 'surface')
		this.entrances.forEach(function(e){
			for(var dy = -1; dy <= 1; dy++)
				for(var dx = -1; dx <= 1; dx++){
					var rx = e[1] % W + dx, ry = Math.floor(e[1] / W) + dy, t = view.terrain[ry * W + rx];
					if(rx < 0 || ry < 0 || rx >= W || ry >= H || !Sim.isRock(t)) continue;
					if(t === Sim.BOULDER){
						Ground.drawBoulder(c, view.terrain, ry * W + rx);
						continue;
					}
					var rock = view.house ? Critters.thing(t) : images['rock' + t];
					var more = dx || dy ? 0 : 4;		//the one that closes the hole is a bit bigger
					if(rock) c.drawImage(rock, rx * TILE - more, ry * TILE - more, TILE + 2 * more, TILE + 2 * more);
				}
		});

	for(i = 0; i < this.food.length; i++){
		x = this.food[i][0] % W * TILE;
		y = Math.floor(this.food[i][0] / W) * TILE;
		if(visible(x, y, 1)) Food.draw(c, this.food[i][0], this.food[i][1], x, y);
	}
	this.now.brood.forEach(function(egg){
		x = egg[0] % W * TILE;
		y = Math.floor(egg[0] / W) * TILE;
		if(visible(x, y, 1)) view.drawBrood(x, y, egg[1], egg[0]);
	});

	//online, show at once where the ant was sent. The answer takes a moment
	var goal = me ? me.goal : -1;
	if(me && this.aim && time < this.aim.until && me.at !== this.aim.tile) goal = this.aim.tile;
	if(goal >= 0 && this.placeOf(goal) === this.view){
		c.strokeStyle = '#ff3';
		c.lineWidth = 2;
		c.globalAlpha = 0.6;
		c.strokeRect(goal % W * TILE + 6, Math.floor(goal / W) * TILE + 6, TILE - 12, TILE - 12);
		c.globalAlpha = 1;
	}

	//what lies in the nest until somebody carries it out
	(this.now.corpses || []).forEach(function(corpse){
		var by = corpse[2] && view.ants[corpse[2]], place = [corpse[0] % W * TILE, Math.floor(corpse[0] / W) * TILE];
		if(by){
			var jaws = view.jaws(by);
			place = [at[by.id][0] + jaws[0], at[by.id][1] + jaws[1]];
		}
		if(visible(place[0], place[1], 1))
			view.drawDead({x: place[0], y: place[1], ant: {id: corpse[0], side: corpse[1] & 1, kind: corpse[1] >> 1, role: 0}}, 0);
	});
	//dead ants, on their backs
	this.dead = this.dead.filter(function(dead){ return time - dead.time < 9000; });
	this.dead.forEach(function(dead){
		if(visible(dead.x, dead.y, 1)) view.drawDead(dead, time);
	});

	var names = {};
	this.now.players.forEach(function(player){ names[player.ant] = player; });
	var crowd = [], id;
	for(id in this.ants)
		if(visible(at[id][0], at[id][1], 2)) crowd.push(this.ants[id]);
	//queens at the bottom, yellow ants on top
	crowd.sort(function(a, b){ return (a.role === 1) - (b.role === 1) || (b.kind === Sim.QUEEN) - (a.kind === Sim.QUEEN) || a.id - b.id; });
	crowd.forEach(function(ant){ view.drawAnt(ant, at[ant.id], time, me && ant.id === me.id); });
	this.now.players.forEach(function(player){
		var ant = player.holds && view.ants[player.ant];
		if(!ant || !visible(at[ant.id][0], at[ant.id][1], 1)) return;
		var jaws = view.jaws(ant);
		Critters.drawHeld(c, player.holds, at[ant.id][0] + TILE / 2 + jaws[0], at[ant.id][1] + TILE / 2 + jaws[1]);
	});
	(this.now.carried || []).forEach(function(pair){
		var ant = view.ants[pair[0]];
		if(!ant || !visible(at[ant.id][0], at[ant.id][1], 1)) return;
		var jaws = view.jaws(ant);
		view.drawBrood(at[ant.id][0] + jaws[0], at[ant.id][1] + jaws[1], pair[1], -1);
	});
	if(this.view === 'surface'){
		this.bugs.forEach(function(bug, i){
			if(bug.kind !== Sim.ANT_LION && visible(at.bugs[i][0], at.bugs[i][1], 3))
				Critters.drawBug(c, bug, at.bugs[i][0] + TILE / 2, at.bugs[i][1] + TILE / 2, time);
		});
		if(this.spider) Spider.draw(c, this.spider, Math.round(at.spider[0] * this.zoom) / this.zoom + TILE / 2, Math.round(at.spider[1] * this.zoom) / this.zoom + TILE / 2);
	} else {
		if(this.level) this.drawWater(x0, x1, time);
		if(this.now.event && this.now.event.kind === 'rain' && at.tick > this.now.event.from) this.drawTrickle(time);
	}

	crowd.forEach(function(ant){
		var player = names[ant.id];
		if(!player || view.now.players.length < 2) return;
		c.font = 'bold ' + Math.round(11 / Math.min(1, view.zoom)) + 'px Arial, sans-serif';
		c.textAlign = 'center';
		c.lineWidth = 3;
		c.strokeStyle = player.side ? '#fff' : '#000';
		c.fillStyle = player.side ? '#b00' : '#ffd';
		c.strokeText(player.name, at[ant.id][0] + TILE / 2, at[ant.id][1] - 5);
		c.fillText(player.name, at[ant.id][0] + TILE / 2, at[ant.id][1] - 5);
	});
	if(this.now.event && this.view === 'surface') this.drawEvent(this.now.event, at.tick, time);
};

//feet, the mower, rain and bug spray
View.prototype.drawEvent = function(event, tick, time){
	var c = this.context, area = VIEWS.surface;
	if(event.kind === 'rain'){
		//clouds gather, then it rains
		var strength = Math.max(0, Math.min(1, (tick - event.from) / 40 + 0.25)) * Math.max(0, Math.min(1, (event.until - tick) / 40));
		c.setTransform(1, 0, 0, 1, 0, 0);
		Critters.drawRain(c, this.canvas.width, this.canvas.height, strength, time);
		return;
	}
	c.save();
	c.beginPath();
	c.rect(area.x, area.y, area.w, area.h);
	c.clip();
	if(event.kind === 'feet') Critters.drawFeet(c, event, tick);
	if(event.kind === 'mower') Mower.draw(c, event, tick, time, this.zoom);
	if(event.kind === 'spray') Critters.drawSpray(c, event, tick, time);
	c.restore();
};

//The sky over a nest, in steps as in old games, with blades of grass before it.
View.prototype.drawSky = function(from, to){
	var c = this.context, area = VIEWS[this.view], x0 = Math.max(from.x, area.x), x1 = Math.min(to.x, area.x + area.w), wide = x1 - x0;
	var rain = this.now.event && this.now.event.kind === 'rain', step = 8, i, x;
	var high = this.house ? [176, 150, 112] : rain ? [112, 126, 140] : [104, 168, 222], low = this.house ? [214, 194, 158] : rain ? [170, 181, 190] : [196, 227, 246];
	for(i = Math.ceil((area.y - from.y) / step); i > 0; i--){
		var part = Math.max(0, 1 - i * step / SKY);
		c.fillStyle = 'rgb(' + high.map(function(h, k){ return Math.round(h + (low[k] - h) * part); }).join(',') + ')';
		c.fillRect(x0, area.y - i * step, wide, step + 0.5);
	}
	if(!this.house){
		c.fillStyle = rain ? '#8f9ba6' : '#eef8ff';
		for(i = 0; i < 6; i++){
			x = area.x + 60 + i * 176 + i * i * 7 % 40;
			var y = area.y - SKY + 10 + i * 13 % 18;
			c.fillRect(x, y + 4, 44, 4);
			c.fillRect(x + 6, y, 22, 4);
			c.fillRect(x + 14, y + 8, 38, 4);
		}
		for(x = Math.floor(x0 / 4) * 4; x < x1; x += 4){
			if(this.terrain[H * W + Math.floor(x / TILE)]) continue;		//an entrance
			var blade = 3 + x / 4 * 7919 % 11 % 8;
			c.fillStyle = x / 4 * 31 % 3 ? '#4d6b22' : '#6d8f35';
			c.fillRect(x, area.y - blade, 2, blade);
		}
	}
	//only for who can use it
	if(this.hint && this.now.you && this.placeOf(this.now.you.at) === this.view){
		var size = Math.min(14 / this.zoom, SKY / 3);
		c.font = 'bold ' + size + 'px Arial, sans-serif';
		c.textAlign = 'center';
		c.textBaseline = 'middle';
		c.fillStyle = this.house ? '#3c2c14' : '#12304a';
		c.fillText(this.hint, (x0 + x1) / 2, area.y - SKY * 0.42);
		c.textBaseline = 'alphabetic';
	}
};

//The flooded part of a nest. All that is dug is one picture in the color of the
//water, of which the part below the surface is shown.
View.prototype.drawWater = function(x0, x1, time){
	var c = this.context, area = VIEWS[this.view], sheets = this.pools(), top = 2 * H * TILE - this.level * TILE - area.y, x, i;
	var bottom = area.h - top, wave = 8;
	if(bottom <= 0) return;
	c.globalAlpha = 0.62;
	c.drawImage(sheets[0], 0, top, area.w, bottom, area.x, area.y + top, area.w, bottom);
	c.globalAlpha = 0.9;
	for(x = Math.floor((x0 * TILE - area.x) / wave) * wave; x < (x1 + 1) * TILE - area.x; x += wave){
		var y = Math.round(top + Math.sin(time / 420 + x / 26) * 1.6 + Math.sin(time / 270 - x / 15));
		if(x >= 0 && y >= 0 && y < area.h - 4) c.drawImage(sheets[1], x, y, wave, 3, area.x + x, area.y + y, wave, 3);
	}
	//bubbles
	c.globalAlpha = 0.55;
	for(i = 0; i < 26; i++){
		var up = (time / (2600 + i * 90) + i * 0.37) % 1, bx = (i * 397 + Math.floor(time / (2600 + i * 90) + i * 0.37) * 211) % area.w, by = area.h - up * bottom;
		if(by > top + 6) c.drawImage(sheets[1], bx, by, 3, 3, area.x + bx, area.y + by, 3, 3);
	}
	c.globalAlpha = 1;
};

//rain runs down the walls of the way in
View.prototype.drawTrickle = function(time){
	var c = this.context, view = this;
	c.fillStyle = '#9cc4f0';
	this.entrances.forEach(function(e){
		if(view.placeOf(e[2]) !== view.view) return;
		var x = e[2] % W, y = Math.floor(e[2] / W), step = 0;
		//down the passage, until it ends or meets the water
		for(; step < H && y < 2 * H - view.level; step++){
			for(var i = 0; i < 3; i++){
				var part = (time / 520 + i / 3 + step * 0.21) % 1;
				c.globalAlpha = 0.75;
				c.fillRect(x * TILE + 7 + (i * 11 + step * 5) % 18, y * TILE + Math.floor(part * 26), 2, 6);
			}
			var next = [0, -1, 1].filter(function(dx){ return view.terrain[(y + 1) * W + x + dx]; });
			if(!next.length) break;
			x += next[0];
			y++;
		}
	});
	c.globalAlpha = 1;
};

//Everything that is dug in this nest, once in blue and once in a lighter blue
View.prototype.pools = function(){
	var pool = this.pool = this.pool || {};
	if(pool.of === this.terrain && pool.view === this.view) return pool.sheets;
	var area = VIEWS[this.view], left = area.x / TILE, view = this;
	pool.of = this.terrain;
	pool.view = this.view;
	pool.sheets = pool.sheets || [0, 1].map(function(){
		var canvas = document.createElement('canvas');
		canvas.width = area.w;
		canvas.height = area.h;
		return canvas;
	});
	pool.sheets.forEach(function(canvas, n){
		var c = canvas.getContext('2d');
		c.globalCompositeOperation = 'source-over';
		c.clearRect(0, 0, area.w, area.h);
		c.drawImage(view.dug, left * TILE, 0, area.w, area.h, 0, 0, area.w, area.h);
		c.globalCompositeOperation = 'source-in';
		var deep = c.createLinearGradient(0, area.h / 2, 0, area.h);
		deep.addColorStop(0, n ? '#cfe6ff' : '#4d8fd8');
		deep.addColorStop(1, n ? '#cfe6ff' : '#1f4a96');
		c.fillStyle = deep;
		c.fillRect(0, 0, area.w, area.h);
		c.fillStyle = '#000';
	});
	return pool.sheets;
};

//where the jaws of an ant are, from its middle
View.prototype.jaws = function(ant){
	var reach = 0.47 * (ant.kind === Sim.QUEEN ? 64 : ant.kind === Sim.WORKER ? 32 : 40), angle = Ants.angle(ant);
	return [Math.sin(angle) * reach, -Math.cos(angle) * reach];
};

//the name of the picture of an ant
View.prototype.colorOf = function(ant){
	if(ant.role === 1) return ant.side ? 'orange' : 'yellow';
	return ant.side ? 'red' : this.view === 'surface' ? 'black' : 'black_under';
};

View.prototype.drawDead = function(dead, time){
	var c = this.context, images = this.images, ant = dead.ant, age = (time - dead.time) / 9000;
	var color = dead.time === 0 ? 'black' : this.colorOf(ant);
	var size = ant.kind === Sim.QUEEN ? 64 : ant.kind === Sim.WORKER ? 32 : 40;
	c.save();
	c.globalAlpha = 0.6 * (1 - age);
	c.translate(dead.x + TILE / 2, dead.y + TILE / 2);
	c.rotate(ant.id % 7);
	c.scale(1, 0.7);
	if(Ants.ready()) Ants.drawDead(c, ant, color);
	else c.drawImage(images[color], 32, 0, 32, 32, -size / 2, -size / 2, size, size);
	c.restore();
};

View.prototype.drawAnt = function(ant, at, time, mine){
	var c = this.context, images = this.images, size = ant.kind === Sim.QUEEN ? 64 : ant.kind === Sim.WORKER ? 32 : 40;
	var middle_x = at[0] + TILE / 2, middle_y = at[1] + TILE / 2, color = this.colorOf(ant);

	if(mine){
		c.strokeStyle = '#ff3';
		c.lineWidth = Math.max(2, 2.5 / this.zoom);
		c.globalAlpha = 0.6 + 0.3 * Math.sin(time / 250);
		c.beginPath();
		c.arc(middle_x, middle_y, 21, 0, 2 * Math.PI);
		c.stroke();
		c.globalAlpha = 1;
	} else if(ant.role === 2 && ant.side === this.now.side || this.exchange && ant.side === this.now.side && ant.role !== 1){
		c.fillStyle = 'rgba(255,255,60,0.28)';
		c.beginPath();
		c.arc(middle_x, middle_y, 16, 0, 2 * Math.PI);
		c.fill();
	}
	//fighting ants shake
	if(ant.fighting){
		middle_x += Math.sin(time / 28 + ant.id) * 2.5;
		middle_y += Math.cos(time / 23 + ant.id * 2) * 2.5;
	}
	//whole dots on the screen, or the thin legs flicker
	middle_x = Math.round(middle_x * this.zoom) / this.zoom;
	middle_y = Math.round(middle_y * this.zoom) / this.zoom;
	if(ant.food){		//between its jaws, so under them
		var jaws = this.jaws(ant);
		Food.drawBite(c, middle_x + jaws[0], middle_y + jaws[1]);
	}
	if(Ants.ready()) Ants.draw(c, ant, color, middle_x, middle_y, time);
	else c.drawImage(images[color], ant.dir % 4 * 32, ant.dir < 4 ? 0 : 32, 32, 32, middle_x - size / 2, middle_y - size / 2, size, size);
	if(ant.kind === Sim.BREEDER || ant.kind === Sim.QUEEN && this.now.landing && ant.role === 1){
		//wings, folded over the back
		c.save();
		c.translate(middle_x, middle_y);
		c.rotate(Ants.angle(ant) - Math.PI / 2);
		c.fillStyle = 'rgba(226,236,255,0.62)';
		c.strokeStyle = 'rgba(90,100,130,0.8)';
		c.lineWidth = 1;
		for(var wing = -1; wing <= 1; wing += 2){
			c.beginPath();
			c.ellipse(-size * 0.2, wing * size * 0.13, size * 0.34, size * 0.1, wing * 0.18, 0, 2 * Math.PI);
			c.fill();
			c.stroke();
		}
		c.restore();
	}
};

View.prototype.drawBrood = function(x, y, stage, seed){
	//egg, larva, pupa
	var c = this.context, w = 3 + stage * 1.6, h = 4.5 + stage * 2.2;
	c.save();
	if(seed < 0) c.translate(x + TILE / 2, y + TILE / 2);		//between the jaws of a nurse
	else c.translate(x + 10 + seed % 5 * 3, y + 10 + seed % 3 * 5);
	c.rotate(seed % 7 * 0.5);
	c.beginPath();
	c.ellipse(0, 0, w, h, 0, 0, 2 * Math.PI);
	c.fillStyle = stage === 2 ? '#d9c48f' : '#f4efdc';
	c.fill();
	c.lineWidth = 1;
	c.strokeStyle = '#6d5a3a';
	c.stroke();
	c.restore();
};

/*
 * The small map: the surface above, both nests below, two pixels a tile
 */

View.prototype.drawMap = function(canvas){
	if(!this.now || !this.terrain) return;
	var c = canvas.getContext('2d'), k = canvas.width / W, i, id;
	function dot(tile, color, size){
		c.fillStyle = color;
		c.fillRect(tile % W * k - (size - k) / 2, Math.floor(tile / W) * k - (size - k) / 2, size, size);
	}
	c.fillStyle = this.house ? '#b9b8ae' : '#7a4a1e';
	c.fillRect(0, 0, canvas.width, H * k);
	c.fillStyle = '#54300f';
	c.fillRect(0, H * k, canvas.width, H * k);
	for(i = 0; i < this.terrain.length; i++){
		if(i < LAYER && Sim.isRock(this.terrain[i])) dot(i, '#bbb', k);
		if(i >= LAYER && this.terrain[i]) dot(i, '#1c0f07', k);
	}
	this.food.forEach(function(pile){ dot(pile[0], '#1fae1f', k); });
	this.entrances.forEach(function(e){ dot(e[1], e[0] ? '#f55' : '#000', k + 3); });
	for(id in this.ants){
		var ant = this.ants[id];
		if(ant.role === 1) continue;
		var tile = Math.floor((ant.y + 16) / TILE) * W + Math.floor((ant.x + 16) / TILE);
		//as in SimAnt: ants that carry food have another color
		dot(tile, ant.side ? (ant.food ? '#ff9c2a' : '#ff5a4a') : ant.food ? '#7be07b' : tile < LAYER ? '#000' : '#9a8f86', ant.kind === Sim.QUEEN ? k + 3 : k);
	}
	if(this.now.water){
		c.fillStyle = 'rgba(80,140,230,0.45)';
		c.fillRect(0, (2 * H - this.now.water) * k, canvas.width, this.now.water * k);
	}
	this.bugs.forEach(function(bug){
		var tile = Math.floor((bug.y + 16) / TILE) * W + Math.floor((bug.x + 16) / TILE);
		dot(tile, ['', '#5dff3a', '#8fd0ff', '#fff'][bug.kind], k + 2);
	});
	var event = this.now.event, tick = this.now.tick, mower = event && event.kind === 'mower' && Sim.mowerAt(event, tick);
	c.fillStyle = 'rgba(255,60,40,0.55)';
	if(mower)
		c.fillRect(mower[0] * k, mower[1] * k, Sim.MOWER_LENGTH * k, Sim.MOWER_W * k);
	if(event && event.kind === 'feet')
		event.steps.forEach(function(step){
			if(tick > step[2] - Sim.SHADOW && tick < step[2] + Sim.FOOT_DOWN)
				c.fillRect(step[0] * k, step[1] * k, (event.turned ? Sim.FOOT_H : Sim.FOOT_W) * k, Math.min(H - step[1], event.turned ? Sim.FOOT_W : Sim.FOOT_H) * k);
		});
	if(this.spider) dot(Math.floor(this.spider.y / TILE) * W + Math.floor(this.spider.x / TILE), '#f0f', k + 2);
	if(this.now.you) dot(this.now.you.at, '#ff0', k + 2);
	c.strokeStyle = '#fff';
	c.lineWidth = 1;
	var from = this.toWorld(0, 0), to = this.toWorld(this.canvas.width, this.canvas.height), area = VIEWS[this.view], s = k / TILE;
	var x0 = Math.max(from.x, area.x) * s, y0 = Math.max(from.y, area.y) * s;
	c.strokeRect(x0 + 0.5, y0 + 0.5, Math.min(to.x, area.x + area.w) * s - x0 - 1, Math.min(to.y, area.y + area.h) * s - y0 - 1);
};

root.View = View;

})(this);
