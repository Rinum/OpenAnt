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

var FILES = {
	black: 'images/ants/blackant.png',
	yellow: 'images/ants/yellowant.png',
	nest: 'images/nest.png',
	dirt: 'images/underground/underground1.png',
	tunnel: 'images/underground/underground2.png'
};
var i;
//in the order of the terrain numbers in Sim.js
for(i = 1; i <= 6; i++) FILES['t' + (i - 1)] = 'images/ground/ground' + i + '.png';
for(i = 1; i <= 3; i++) FILES['t' + (i + 5)] = 'images/foliage/foliage' + i + '.png';
for(i = 1; i <= 6; i++) FILES['t' + (i + 8)] = 'images/foliage/rock' + i + '.png';

/*
 * Images
 */

View.load = function(done, failed){
	var images = {}, left = Object.keys(FILES).length, broken = false;
	Object.keys(FILES).forEach(function(key){
		var image = new Image();
		image.onload = function(){
			images[key] = image;
			if(--left === 0) done(View.prepare(images));
		};
		image.onerror = function(){
			if(!broken) failed(FILES[key]);
			broken = true;
		};
		image.src = FILES[key];
	});
};

function canvasOf(image){
	var canvas = document.createElement('canvas');
	canvas.width = image.width;
	canvas.height = image.height;
	canvas.getContext('2d').drawImage(image, 0, 0);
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
	var from = new Uint8ClampedArray(pixels.data), w = canvas.width, h = canvas.height;
	function solid(x, y){
		return x >= 0 && y >= 0 && x < w && y < h && from[(y * w + x) * 4 + 3] > 100;
	}
	for(var y = 0; y < h; y++)
		for(var x = 0; x < w; x++){
			var k = (y * w + x) * 4;
			var inner = solid(x - 1, y) && solid(x + 1, y) && solid(x, y - 1) && solid(x, y + 1);
			var near = !solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1));
			var out = change(from[k], from[k + 1], from[k + 2], from[k + 3], inner, near);
			for(var c = 0; c < 4; c++) pixels.data[k + c] = out[c];
		}
	context.putImageData(pixels, 0, 0);
	return canvas;
}

//There is art for black and yellow ants. The rest is made from it.
View.prepare = function(images){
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
	Food.prepare();
	return images;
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
	parent.appendChild(this.canvas);
	this.reset();
	this.resize();
}

View.prototype.reset = function(){
	this.now = null;		//the newest snapshot
	this.ants = {};			//by id, with their last place in px and py
	this.terrain = null;
	this.entrances = [];
	this.food = [];
	this.scent = [];
	this.show_scent = false;
	this.arrived = 0;
	this.interval = 50;
	this.view = 'surface';
	this.zoom = 1;
	this.x = this.y = 0;	//world pixel in the middle of the screen
	this.follow = true;
	this.exchange = false;
	this.map_stale = true;
};

View.prototype.resize = function(){
	var w = this.parent.clientWidth, h = this.parent.clientHeight;
	if(this.canvas.width !== w || this.canvas.height !== h){
		this.canvas.width = w;
		this.canvas.height = h;
	}
};

View.prototype.take = function(snapshot, time){
	var first = !this.now, moved = this.positions(time), old = this.ants, view = this;
	if(first || snapshot.tick < this.now.tick) old = {};
	if(!first)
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
		view.ants[ant.id] = ant;
	});
	var spider = snapshot.spider;
	if(spider){
		var last = this.spider;
		this.spider = {x: spider[0], y: spider[1], dir: spider[2], rest: spider[3], px: spider[0], py: spider[1]};
		if(last && moved.spider && Math.abs(moved.spider[0] - spider[0]) < 3 * TILE && Math.abs(moved.spider[1] - spider[1]) < 3 * TILE){
			this.spider.px = moved.spider[0];
			this.spider.py = moved.spider[1];
		}
	} else {
		this.spider = null;
	}
	if(snapshot.terrain){
		this.terrain = [];
		for(var i = 0; i < snapshot.terrain.length; i++)
			this.terrain.push(parseInt(snapshot.terrain[i], 16));
		this.entrances = snapshot.entrances;
		this.paintGround();
	}
	if(snapshot.food) this.food = snapshot.food;
	if(snapshot.scent) this.scent = snapshot.scent;

	//go where the yellow ant goes
	var me = snapshot.you, place = me && this.placeOf(me.at);
	if(me && this.follow && (first || place !== this.view))
		this.look(place, me.at);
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
		this.painted = [];
	}
	var images = this.images;
	for(var i = 0; i < this.terrain.length; i++){
		var t = this.terrain[i];
		if(this.painted[i] === t) continue;
		this.painted[i] = t;
		var from = i < LAYER ? images['t' + t] : t ? images.tunnel : images.dirt, fx = 0, fy = 0, size = TILE;
		this.grounds.forEach(function(ground){
			//half the size of the one before, so every dot is the average of four
			var to = TILE * ground.scale, x = i % W * to, y = Math.floor(i / W) * to;
			ground.context.drawImage(from, fx, fy, size, size, x, y, to, to);
			from = ground.canvas;
			fx = x;
			fy = y;
			size = to;
		});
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
	var s = this.spider;
	if(s) out.spider = [s.px + (s.x - s.px) * part, s.py + (s.y - s.py) * part];
	return out;
};

/*
 * Camera
 */

View.prototype.look = function(view, tile){
	this.view = view;
	if(tile !== undefined && tile >= 0){
		this.x = (tile % W + 0.5) * TILE;
		this.y = (Math.floor(tile / W) + 0.5) * TILE;
	}
	this.keepInside();
};

View.prototype.keepInside = function(){
	var area = VIEWS[this.view];
	var half_w = this.canvas.width / 2 / this.zoom, half_h = this.canvas.height / 2 / this.zoom;
	this.x = area.w <= 2 * half_w ? area.x + area.w / 2 : Math.max(area.x + half_w, Math.min(area.x + area.w - half_w, this.x));
	this.y = area.h <= 2 * half_h ? area.y + area.h / 2 : Math.max(area.y + half_h, Math.min(area.y + area.h - half_h, this.y));
};

View.prototype.scroll = function(dx, dy){
	this.follow = false;
	this.x += dx / this.zoom;
	this.y += dy / this.zoom;
	this.keepInside();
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
	var p = this.toWorld(sx, sy), at = this.positions(performance.now()), best = null, distance = 40;
	for(var id in this.ants){
		var ant = this.ants[id];
		if(ant.side !== this.now.side || ant.role === 1 || ant.kind === Sim.QUEEN) continue;
		var d = Math.hypot(at[id][0] + TILE / 2 - p.x, at[id][1] + TILE / 2 - p.y);
		if(d < distance){
			distance = d;
			best = ant;
		}
	}
	return best;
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

	if(me && this.follow && at[me.id]){
		this.x += (at[me.id][0] + TILE / 2 - this.x) * 0.12;
		this.y += (at[me.id][1] + TILE / 2 - this.y) * 0.12;
	}
	this.keepInside();

	c.setTransform(1, 0, 0, 1, 0, 0);
	c.fillStyle = '#1b120b';
	c.fillRect(0, 0, this.canvas.width, this.canvas.height);
	//whole pixels, or lines show between the tiles
	var left = Math.round(this.canvas.width / 2 - this.x * this.zoom), top = Math.round(this.canvas.height / 2 - this.y * this.zoom);
	c.setTransform(this.zoom, 0, 0, this.zoom, left, top);

	var from = this.toWorld(0, 0), to = this.toWorld(this.canvas.width, this.canvas.height);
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

	if(this.view === 'surface' && this.show_scent){
		c.fillStyle = '#ffe14d';
		for(i = 0; i < this.scent.length; i += 2){
			c.globalAlpha = Math.min(0.55, 0.08 + this.scent[i + 1] / 350);
			c.fillRect(this.scent[i] % W * TILE, Math.floor(this.scent[i] / W) * TILE, TILE, TILE);
		}
		c.globalAlpha = 1;
	}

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
			var light = c.createLinearGradient(0, by, 0, by + TILE * 1.6);
			light.addColorStop(0, 'rgba(190,225,255,0.75)');
			light.addColorStop(1, 'rgba(190,225,255,0)');
			c.fillStyle = light;
			c.fillRect(bx - TILE / 2, by, TILE, TILE * 1.6);
		}
	});

	for(i = 0; i < this.food.length; i++){
		x = this.food[i] % W * TILE;
		y = Math.floor(this.food[i] / W) * TILE;
		if(visible(x, y, 1)) Food.draw(c, this.food[i], x, y);
	}
	this.now.brood.forEach(function(egg){
		x = egg[0] % W * TILE;
		y = Math.floor(egg[0] / W) * TILE;
		if(visible(x, y, 1)) view.drawBrood(x, y, egg[1], egg[0]);
	});

	if(me && me.goal >= 0 && this.placeOf(me.goal) === this.view){
		c.strokeStyle = '#ff3';
		c.lineWidth = 2;
		c.globalAlpha = 0.6;
		c.strokeRect(me.goal % W * TILE + 6, Math.floor(me.goal / W) * TILE + 6, TILE - 12, TILE - 12);
		c.globalAlpha = 1;
	}

	var names = {};
	this.now.players.forEach(function(player){ names[player.ant] = player; });
	var crowd = [], id;
	for(id in this.ants)
		if(visible(at[id][0], at[id][1], 2)) crowd.push(this.ants[id]);
	//queens at the bottom, yellow ants on top
	crowd.sort(function(a, b){ return (a.role === 1) - (b.role === 1) || (b.kind === Sim.QUEEN) - (a.kind === Sim.QUEEN) || a.id - b.id; });
	crowd.forEach(function(ant){ view.drawAnt(ant, at[ant.id], time, me && ant.id === me.id); });
	if(this.spider && this.view === 'surface') this.drawSpider(at.spider, time);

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
};

View.prototype.drawAnt = function(ant, at, time, mine){
	var c = this.context, images = this.images, size = ant.kind === Sim.QUEEN ? 64 : ant.kind === Sim.SOLDIER ? 40 : 32;
	var middle_x = at[0] + TILE / 2, middle_y = at[1] + TILE / 2, sheet;
	if(ant.role === 1)
		sheet = ant.side ? images.orange : images.yellow;
	else
		sheet = ant.side ? images.red : this.view === 'surface' ? images.black : images.black_under;

	if(mine){
		c.strokeStyle = '#ff3';
		c.lineWidth = Math.max(2, 2.5 / this.zoom);
		c.globalAlpha = 0.6 + 0.3 * Math.sin(time / 250);
		c.beginPath();
		c.arc(middle_x, middle_y, 21, 0, 2 * Math.PI);
		c.stroke();
		c.globalAlpha = 1;
	} else if(ant.role === 2 && ant.side === this.now.side || this.exchange && ant.side === this.now.side && ant.kind !== Sim.QUEEN && ant.role !== 1){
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
	var sx = ant.dir % 4 * 32, sy = ant.dir < 4 ? 0 : 32;
	c.drawImage(sheet, sx, sy, 32, 32, middle_x - size / 2, middle_y - size / 2, size, size);
	if(ant.food){
		//between the jaws: N S E W NW NE SW SE
		var reach = size * (ant.dir < 4 ? 0.46 : 0.36);
		Food.drawBite(c, middle_x + [0, 0, 1, -1, -1, 1, -1, 1][ant.dir] * reach, middle_y + [-1, 1, 0, 0, -1, -1, 1, 1][ant.dir] * reach);
	}
};

View.prototype.drawBrood = function(x, y, stage, seed){
	//egg, larva, pupa
	var c = this.context, w = 3 + stage * 1.6, h = 4.5 + stage * 2.2;
	c.save();
	c.translate(x + 10 + seed % 5 * 3, y + 10 + seed % 3 * 5);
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

View.prototype.drawSpider = function(at, time){
	var c = this.context, spider = this.spider;
	var angle = [-90, 90, 0, 180, -135, -45, 135, 45][spider.dir] * Math.PI / 180;
	c.save();
	c.translate(at[0] + TILE / 2, at[1] + TILE / 2);
	c.rotate(angle);
	c.lineCap = 'round';
	c.strokeStyle = '#1d130c';
	c.lineWidth = 3;
	for(var side = -1; side <= 1; side += 2)
		for(var leg = 0; leg < 4; leg++){
			var swing = spider.rest ? 0 : Math.sin(time / 70 + leg * 1.7 + side) * 4;
			var out = -20 + leg * 14 + swing;
			c.beginPath();
			c.moveTo(-4 + leg * 4, 0);
			c.lineTo(out * 0.7, side * 19);
			c.lineTo(out * 1.35, side * 33);
			c.stroke();
		}
	c.fillStyle = '#33221a';
	c.beginPath(); c.ellipse(-13, 0, 16, 13, 0, 0, 2 * Math.PI); c.fill();
	c.fillStyle = '#4b3324';
	c.beginPath(); c.ellipse(-15, 0, 9, 6, 0, 0, 2 * Math.PI); c.fill();
	c.fillStyle = '#2a1b13';
	c.beginPath(); c.ellipse(7, 0, 10, 9, 0, 0, 2 * Math.PI); c.fill();
	c.fillStyle = '#e8e2d0';
	c.fillRect(12, -5, 3, 3);
	c.fillRect(12, 2, 3, 3);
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
	c.fillStyle = '#7a4a1e';
	c.fillRect(0, 0, canvas.width, H * k);
	c.fillStyle = '#54300f';
	c.fillRect(0, H * k, canvas.width, H * k);
	for(i = 0; i < this.terrain.length; i++){
		if(i < LAYER && this.terrain[i] >= Sim.GROUNDS + Sim.PLANTS) dot(i, '#bbb', k);
		if(i >= LAYER && this.terrain[i]) dot(i, '#1c0f07', k);
	}
	this.food.forEach(function(tile){ dot(tile, '#1fae1f', k); });
	this.entrances.forEach(function(e){ dot(e[1], e[0] ? '#f55' : '#000', k + 3); });
	for(id in this.ants){
		var ant = this.ants[id];
		if(ant.role === 1) continue;
		var tile = Math.floor((ant.y + 16) / TILE) * W + Math.floor((ant.x + 16) / TILE);
		dot(tile, ant.side ? '#ff5a4a' : tile < LAYER ? '#000' : '#9a8f86', ant.kind === Sim.QUEEN ? k + 3 : k);
	}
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
