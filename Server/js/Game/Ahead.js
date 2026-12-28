/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * Online, an order goes to the host and the answer comes back, and until then our
 * own yellow ant would stand still. So a guest does not wait: the way is found
 * here with the same rules, and the ant sets off at once. The host does the same a
 * moment later. Every picture says how many of our orders the host had heard, and
 * when it heard the last one, so it can be compared with where the ant was here
 * the same time after that order. When it is somewhere else, the host is right.
 */
(function(root){

var Sim = root.Sim || require('./Sim.js');
var W = Sim.W, TILE = Sim.TILE, LAYER = Sim.LAYER, TICK = 1000 / Sim.TPS;
var FAR = 1.6 * TILE;		//further from the host than this is wrong
var KEEP = 4000;			//milliseconds that we remember where the ant was
var BLEND = 260;			//and that it takes to slide to another place, plus
var BLEND_FAR = 2;			//so many for every pixel
var MOST_ORDERS = 40;
//by direction, as in Sim.js
var DX = [0, 0, 1, -1, -1, 1, -1, 1];
var DY = [-1, 1, 0, 0, -1, -1, 1, 1];

function Ahead(){
	this.reset();
}

//Also for a new connection, where the orders are counted from the start
Ahead.prototype.reset = function(){
	this.orders = [];		//{n, time}: when we gave them
	this.last = 0;			//our last order to walk
	this.newest = null;		//what the last picture that came in said about our ant
	//{id, from, time, off, hold}: on the way from there to where it should be. With hold it
	//went through an entrance, and stays in front of it until the picture shows that
	this.slide = null;
	this.leave();
};

Ahead.prototype.leave = function(){
	this.id = -1;			//the ant that walks ahead, or -1
	this.legs = [];			//{from, to, start, end}: from tile to tile
	this.goal = -1;
	this.edge = false;		//the last leg ends in front of dirt, where it digs
};

//The rules that finding a way needs, with the ground that we see. view has the
//terrain, the entrances and the food.
Ahead.prototype.world = function(view){
	var sim = this.sim;
	if(!sim){
		sim = this.sim = Object.create(Sim.prototype);
		sim.cost = new Float64Array(2 * LAYER);
		sim.came = new Int32Array(2 * LAYER);
		sim.tell = function(){};
		sim.colonies = [{exit: {}}, {exit: {}}];
	}
	if(sim.holes !== view.entrances){
		sim.holes = view.entrances;
		sim.entrances = view.entrances.map(function(e){ return {side: e[0], top: e[1], bottom: e[2]}; });
		sim.link = new Int32Array(2 * LAYER).fill(-1);
		sim.entrances.forEach(function(e){
			sim.link[e.top] = e.bottom;
			sim.link[e.bottom] = e.top;
		});
	}
	if(sim.piles !== view.food){
		sim.piles = view.food;
		sim.food = {};
		view.food.forEach(function(pile){ sim.food[pile[0]] = pile[1]; });
	}
	sim.terrain = view.terrain;
	return sim;
};

//how long a step takes: the host moves ants in whole ticks
function stepTime(from, to, kind){
	var slanted = from % W !== to % W && Math.floor(from / W) !== Math.floor(to / W);
	return Math.ceil((slanted ? 1.414 : 1) * TILE / (kind === Sim.QUEEN && from >= LAYER ? Sim.SPEED.queen : Sim.SPEED.player)) * TICK;
}

function below(place){ return place[1] >= LAYER / W * TILE; }

function placeOn(leg, time){
	var x = leg.from % W, y = Math.floor(leg.from / W);
	if(leg.from === leg.to) return [x * TILE, y * TILE];		//it stands there, since always
	var part = Math.max(0, Math.min(1, (time - leg.start) / (leg.end - leg.start)));
	return [(x + (leg.to % W - x) * part) * TILE, (y + (Math.floor(leg.to / W) - y) * part) * TILE];
}

Ahead.prototype.legAt = function(time){
	var i = this.legs.length - 1;
	while(i > 0 && this.legs[i].start > time) i--;
	return this.legs[i];
};

//From the end of the last leg along a path. An entrance is only gone through
//when the host says so, and into dirt when we see that it has been dug.
Ahead.prototype.follow = function(path, time){
	var leg = this.legs[this.legs.length - 1], at = Math.max(time, leg.end), from = leg.to;
	this.edge = false;
	for(var i = 0; i < path.length && path[i] !== this.sim.link[from]; i++){
		if(!this.sim.passable(path[i])){
			this.edge = true;
			return;
		}
		leg = {from: from, to: path[i], start: at, end: at + stepTime(from, path[i], this.newest.kind)};
		this.legs.push(leg);
		from = leg.to;
		at = leg.end;
	}
};

//Go on from where the ant is in the last picture, as if it was there at this time.
Ahead.prototype.begin = function(start){
	var now = this.newest, x = now.x - now.at % W * TILE, y = now.y - Math.floor(now.at / W) * TILE;
	this.leave();
	this.id = now.id;
	this.legs = [{from: now.at, to: now.at, start: -Infinity, end: start}];
	if(x || y){
		var next = now.at + DX[now.dir] + DY[now.dir] * W, length = stepTime(now.at, next, now.kind);
		start -= length * Math.max(Math.abs(x), Math.abs(y)) / TILE;
		this.legs.push({from: now.at, to: next, start: start, end: start + length});
	}
	if(now.goal >= 0)
		this.follow(this.sim.findPath(this.legs[this.legs.length - 1].to, now.goal, true) || [], start);
	this.goal = now.goal;
};

//We gave an order, the n-th that this host gets from us. seen: where our ant is on
//the screen. ping: milliseconds to the host and back.
Ahead.prototype.order = function(command, n, time, view, seen, ping){
	this.orders.push({n: n, time: time});
	if(this.orders.length > MOST_ORDERS) this.orders.shift();
	var now = this.newest, through = command.type === 'act' && command.through;
	if(!now || now.still || !seen || !view.terrain || command.type !== 'move' && command.type !== 'act') return;
	var sim = this.world(view), tile = command.y * W + command.x, dirt = false;
	if(command.type === 'act' && !through){
		//Only walking and digging. For the rest the first click has set it off already
		if(now.holds || command.ant !== null && command.ant !== undefined || tile < LAYER && !sim.passable(tile)) return;
	} else if(!through){
		tile = sim.nearestOpen(tile);
		if(tile < 0) return;
	}
	//When the host hears this, the last picture is old: as long as a word there and
	//back takes, and the time since
	if(this.id !== now.id) this.begin(now.time - (ping || 0));
	//The step that it is taking comes first. The host moves ants after it has heard us
	var leg = this.legAt(time - TICK), ant = {side: now.side, kind: now.kind, at: leg.to, next: -1, holds: null, player: null}, path;
	if(through){
		sim.goThrough(ant);
		path = ant.path;
	} else {
		if(command.type === 'act'){
			tile = sim.wayThrough(ant, tile);
			var local = tile % (W / 2);
			//as in Sim.js: the top of the nest is dug from below
			if(tile >= LAYER && tile < LAYER + W && !sim.passable(tile) && Sim.help.nestOf(tile) === now.side && leg.to >= LAYER && local > 0 && local < W / 2 - 1){
				tile += W;
				dirt = true;
			} else {
				dirt = sim.diggable(tile);
				if(!dirt) tile = sim.nearestOpen(tile);
			}
		}
		path = tile < 0 ? null : sim.findPath(leg.to, tile, dirt);
	}
	if(!path || now.kind === Sim.QUEEN && path.some(function(i){ return i < LAYER; })) path = [];
	this.slide = {id: this.id, from: seen, time: time};
	this.last = n;
	this.wrongs = 0;
	this.legs = this.legs.slice(0, this.legs.indexOf(leg) + 1);
	this.goal = path.length ? path[path.length - 1] : leg.to;
	this.follow(path, time);
	while(this.legs.length > 1 && this.legs[0].end < time - KEEP) this.legs.shift();
};

//A picture of the game has come in. It may still have to wait before it is shown.
Ahead.prototype.hear = function(snapshot, time){
	var old = this.newest, me = snapshot.you, heard = snapshot.heard, order = null, place = null, i;
	if(old && old.game === snapshot.game && snapshot.tick <= old.tick) return;
	if(old && old.game !== snapshot.game) this.newest = this.slide = null;
	if(me && heard)
		for(i = 0; i < snapshot.ants.length && !place; i += 2)
			if(snapshot.ants[i] === me.id) place = Sim.unpack([me.id, snapshot.ants[i + 1]])[0];
	if(!place){
		this.newest = null;
		return this.leave();
	}
	this.newest = {id: me.id, at: me.at, goal: me.goal, kind: me.kind, holds: me.holds, side: snapshot.side, x: place.x, y: place.y, dir: place.dir,
		game: snapshot.game, tick: snapshot.tick, time: time, still: snapshot.over || snapshot.landing};
	if(this.id < 0) return;
	if(this.id !== me.id || this.newest.still) return this.leave();
	for(i = 0; i < this.orders.length; i++)
		if(this.orders[i].n === heard[0]) order = this.orders[i];
	if(!order) return;
	var knows = heard[0] >= this.last;
	//it goes somewhere else, or has stopped on the way
	if(knows && me.goal >= 0 && me.goal !== this.goal) return this.stop(time);
	var then = Math.min(time, order.time + (snapshot.tick - heard[1]) * TICK), leg = this.legAt(then);
	if(leg.start > then) return;
	var here = placeOn(leg, then), end = this.legs[this.legs.length - 1];
	var wrong = Math.max(Math.abs(here[0] - place.x), Math.abs(here[1] - place.y)) > FAR;
	if(wrong && knows && me.goal >= 0 && ++this.wrongs < 3){
		//to the same place, but by another way
		here = this.drawn(time);
		this.begin(then);
		this.slide = {id: this.id, from: here, time: time};
	} else if(wrong || knows && me.goal < 0 && me.at !== end.to && then > end.end + 600){
		this.stop(time);
	}
	if(wrong) this.slide.hold = below(here) !== below([place.x, place.y]);
};

//where the ant that walks ahead is on the screen, perhaps still on a slide
Ahead.prototype.drawn = function(time){
	return this.place(this.id, this.slide ? this.slide.from : [0, 0], time);
};

//From now on the ant is where the host says, but it does not jump there.
Ahead.prototype.stop = function(time){
	this.slide = {id: this.id, from: this.drawn(time), time: time};
	this.leave();
};

//Where to draw our ant. here: where it is in the pictures of the host.
Ahead.prototype.place = function(id, here, time){
	var place = here, slide = this.slide, leg;
	if(id === this.id){
		leg = this.legAt(time);
		place = placeOn(leg, time);
	}
	if(!slide || slide.id !== id) return place;
	if(slide.hold){
		if(below(slide.from) === below(here) && time - slide.time < 1000) return slide.from;
		this.slide = null;
		return place;
	}
	//It walks as it should from the first moment. Only how far it is off gets less
	if(!slide.off) slide.off = [slide.from[0] - place[0], slide.from[1] - place[1]];
	var far = Math.max(Math.abs(slide.off[0]), Math.abs(slide.off[1]));
	var part = Math.max(0, (time - slide.time) / (BLEND + BLEND_FAR * far)), left = 1 - part * part * (3 - 2 * part);
	if(part >= 1 || far > 5 * TILE){
		this.slide = null;
		return place;
	}
	return [place[0] + slide.off[0] * left, place[1] + slide.off[1] * left];
};

//Which way our ant looks while it walks ahead, or -1
Ahead.prototype.direction = function(id, time){
	if(id !== this.id) return -1;
	var leg = this.legAt(time), dx = leg.to % W - leg.from % W, dy = Math.floor(leg.to / W) - Math.floor(leg.from / W);
	for(var d = 0; d < 8; d++)
		if(DX[d] === dx && DY[d] === dy) return d;
	return -1;
};

//The host has got to where we are: there is nothing to be ahead of any more.
//snapshot: the picture that is shown from now on. here: where our ant is in it
Ahead.prototype.settle = function(snapshot, here, time){
	if(this.id < 0 || !snapshot.heard || snapshot.heard[0] < this.last || snapshot.you.goal >= 0 && !this.edge) return;
	var leg = this.legs[this.legs.length - 1], place = placeOn(leg, time);
	if(time >= leg.end && place[0] === here[0] && place[1] === here[1]) this.leave();
};

root.Ahead = Ahead;

})(this);
