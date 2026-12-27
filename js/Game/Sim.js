/*
 * This file is part of Open Ant.
 *
 * Open Ant is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * The rules of the game. Nothing here draws or listens to the mouse, so the
 * same file runs in the page and in the tests.
 *
 *	var sim = new Sim({seed: 1});
 *	sim.addPlayer('ann', Sim.BLACK);	//any number of players, at any time
 *	sim.command('ann', {type: 'move', x: 10, y: 12});
 *	sim.tick();							//20 times a second
 *	sim.snapshot('ann');				//everything ann needs to draw the game
 *	sim.removePlayer('ann');
 *
 * Each player leads one yellow ant. Players on the same side share a colony. A
 * side without players is run by the computer.
 *
 * The map is 64 tiles wide. Rows 0-31 are the surface, rows 32-63 are
 * underground: the black nest on the left half and the red nest on the right.
 * A tile is a single number: y * 64 + x.
 */
(function(root){

var W = 64, H = 32;
var LAYER = W * H;			//first underground tile
var CELLS = LAYER * 2;
var TILE = 32;				//pixels
var TPS = 20;				//ticks per second

//terrain on the surface: 0-5 ground, 6-8 plants, 9-14 rocks
var GROUNDS = 6, PLANTS = 3, ROCKS = 6, FIRST_ROCK = GROUNDS + PLANTS;
//terrain underground
var DIRT = 0, TUNNEL = 1;

var BLACK = 0, RED = 1, SPIDER = 2;
var WORKER = 0, SOLDIER = 1, QUEEN = 2;

//pixels per tick
var SPEED = {player: 7, ant: 4, spider: 5};
var HP = [10, 22, 300], PLAYER_BONUS_HP = 12, SPIDER_HP = 90;
var DAMAGE = [2, 5, 3], PLAYER_BONUS_DAMAGE = 1, SPIDER_DAMAGE = 6;

var MAX_ANTS = 100;			//per colony
var MAX_BROOD = 20;
var MAX_ENTRANCES = 4;
var EGG_TICKS = 90;			//between eggs
var GROW_TICKS = 400;		//egg to ant, without nurses
var DIG_TICKS = 30;
var PLAYER_DIG_TICKS = 8;
var HUNGRY = 50;			//below this the yellow ant eats food instead of lifting it
var MEAL = 40;
var FIRST_RAID = 5 * 60 * TPS;	//the computer leaves you alone this long
var RAID_TICKS = 150 * TPS;	//and then this long between raids

var DX = [0, 0, 1, -1, -1, 1, -1, 1];
var DY = [-1, 1, 0, 0, -1, -1, 1, 1];
//same order as the ant sprites: N S E W NW NE SW SE

function Sim(options){
	options = options || {};
	this.level = options.level || 1;	//how strong the computer plays
	this.experiment = !!options.experiment;

	this.seed = (options.seed === undefined ? Math.floor(Math.random() * 4294967296) : options.seed) >>> 0;
	this.now = 0;
	this.next_id = 1;
	this.over = false;
	this.winner = -1;
	this.paused = false;

	this.terrain = new Uint8Array(CELLS);
	this.food = new Uint8Array(CELLS);
	this.link = new Int32Array(CELLS).fill(-1);	//the other end of an entrance
	this.entrances = [];						//{side, top, bottom}
	this.surface_food = 0;
	this.ants = [];
	this.spider = null;
	this.spider_due = 45 * TPS;
	this.colonies = [];
	this.players = {};

	//versions let a snapshot leave out what the client already has
	this.version = {map: 1, food: 1};

	this.queue = new Int32Array(CELLS);
	this.came = new Int32Array(CELLS);
	this.cost = new Float64Array(CELLS);
	this.first = new Int32Array(CELLS);	//first ant on a tile, -1 for none

	this.makeSurface();
	this.makeColony(BLACK, 12, 16);
	this.makeColony(RED, 51, 16);
	this.updateFields();
	while(this.surface_food < 80)
		this.growFood();
	this.indexAnts();
}

/*
 * Helpers
 */

//mulberry32: small, and repeatable for the tests
Sim.prototype.random = function(){
	this.seed = (this.seed + 0x6D2B79F5) >>> 0;
	var t = this.seed;
	t = Math.imul(t ^ (t >>> 15), t | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

Sim.prototype.pick = function(n){
	return Math.floor(this.random() * n);
};

Sim.prototype.normal = function(center, deviation){
	var u = 1 - this.random(), v = this.random();
	return Math.round(center + deviation * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v));
};

function xOf(i){ return i % W; }
function yOf(i){ return Math.floor(i / W); }
function under(i){ return i >= LAYER; }
function inside(x, y){ return x >= 0 && x < W && y >= 0 && y < H * 2; }

//whose nest an underground tile is in
function nestOf(i){ return xOf(i) < W / 2 ? BLACK : RED; }

//tiles apart, or a large number when one is underground and the other is not
function apart(a, b){
	if(under(a) !== under(b))
		return 999;
	return Math.max(Math.abs(xOf(a) - xOf(b)), Math.abs(yOf(a) - yOf(b)));
}

Sim.prototype.passable = function(i){
	return under(i) ? this.terrain[i] === TUNNEL : this.terrain[i] < FIRST_ROCK;
};

//Dirt that may be dug. The outer edge stays, so the two nests never meet.
Sim.prototype.diggable = function(i){
	if(!under(i) || this.terrain[i] !== DIRT)
		return false;
	var x = xOf(i) % (W / 2), y = yOf(i) - H;
	return x > 0 && x < W / 2 - 1 && y > 0 && y < H - 1;
};

//The tile one step from i in direction d, or -1 if an ant can not go there.
//With dig set, dirt counts as open.
Sim.prototype.step = function(i, d, dig){
	var x = xOf(i) + DX[d], y = yOf(i) + DY[d];
	if(!inside(x, y))
		return -1;
	var n = y * W + x;
	if(under(n) !== under(i))
		return -1;
	if(!this.passable(n) && !(dig && this.diggable(n)))
		return -1;
	if(d > 3 && !dig){
		//no squeezing diagonally between two blocked tiles
		if(!this.passable(yOf(i) * W + x) && !this.passable(y * W + xOf(i)))
			return -1;
	} else if(d > 3 && under(i)){
		return -1;	//tunnels are dug straight
	}
	return n;
};

/*
 * Setting up
 */

Sim.prototype.makeSurface = function(){
	for(var i = 0; i < LAYER; i++){
		if(this.pick(11) > 8)
			this.terrain[i] = GROUNDS + this.pick(PLANTS + ROCKS);
		else
			this.terrain[i] = this.pick(GROUNDS);
	}
};

Sim.prototype.makeColony = function(side, x, y){
	var colony = {
		side: side,
		health: 100,
		hunger: 0,
		brood: [],				//{tile, age, kind}
		behavior: {forage: 60, dig: 15, nurse: 25},
		soldiers: 20,			//percent of eggs that become soldiers
		home: new Int16Array(CELLS),	//steps to the queen
		exit: new Int16Array(CELLS),	//steps to the surface
		trail: new Float32Array(LAYER),	//scent left by ants bringing food home
		stored: 0,
		tunnels: 0,
		egg: 40,
		raided: 0,
		starved: 0,
		queen: null
	};
	this.colonies[side] = colony;

	//clear the ground around the entrance
	for(var dy = -3; dy <= 3; dy++)
		for(var dx = -3; dx <= 3; dx++)
			this.terrain[(y + dy) * W + x + dx] = this.pick(GROUNDS);

	//a shaft down to the queen's chamber
	var column = this.columnFor(side, x), chamber = H + 9;
	for(var row = H; row <= chamber; row++)
		this.carve(row * W + column);
	for(dy = -1; dy <= 1; dy++)
		for(dx = -2; dx <= 2; dx++)
			this.carve((chamber + dy) * W + column + dx);
	this.addEntrance(side, y * W + x);

	colony.queen = this.addAnt(side, QUEEN, chamber * W + column);
	var i;
	for(i = 0; i < 8; i++)
		this.addAnt(side, WORKER, chamber * W + column + this.pick(5) - 2);
	for(i = 0; i < 2; i++)
		this.addAnt(side, SOLDIER, (chamber - 1) * W + column + this.pick(5) - 2);
	for(dx = -2; dx <= 2; dx++){
		this.putFood((chamber + 1) * W + column + dx);
		this.putFood((chamber - 1) * W + column + dx);
	}
};

//the nest column under a surface column
Sim.prototype.columnFor = function(side, x){
	return side * W / 2 + Math.max(1, Math.min(W / 2 - 2, Math.floor(x / 2)));
};

Sim.prototype.carve = function(i){
	if(this.terrain[i] === TUNNEL)
		return;
	this.terrain[i] = TUNNEL;
	this.colonies[nestOf(i)].tunnels++;
	this.fields_stale = true;
	this.version.map++;
};

Sim.prototype.addEntrance = function(side, top){
	var bottom = H * W + this.columnFor(side, xOf(top));
	this.carve(bottom);
	this.link[top] = bottom;
	this.link[bottom] = top;
	this.entrances.push({side: side, top: top, bottom: bottom});
	this.fields_stale = true;
	this.version.map++;
};

Sim.prototype.addAnt = function(side, kind, tile){
	var ant = {
		id: this.next_id++,
		side: side,
		kind: kind,
		at: tile,
		next: -1,		//the tile it is walking to
		gone: 0,		//pixels walked towards next
		dir: 1,
		hp: HP[kind],
		food: false,
		job: 'forage',
		heading: this.pick(8),
		guard: this.random() < 0.5,		//a soldier's post: the queen, or the entrance
		target: -1,		//what a digger is digging
		work: 0,
		path: null,
		leader: null,	//the player whose orders it follows
		raiding: false,
		fighting: false,
		player: null	//set for a yellow ant
	};
	this.ants.push(ant);
	return ant;
};

/*
 * Players
 */

Sim.prototype.playersOf = function(side){
	var out = [];
	for(var id in this.players)
		if(this.players[id].side === side)
			out.push(this.players[id]);
	return out;
};

//Without a side, the player goes to the one with fewer players.
Sim.prototype.addPlayer = function(id, side, name){
	this.removePlayer(id);
	if(side !== BLACK && side !== RED)
		side = this.playersOf(RED).length < this.playersOf(BLACK).length ? RED : BLACK;
	if(!this.playersOf(side).length)
		this.ants.forEach(function(ant){	//the computer's plans end here
			if(ant.side === side) ant.raiding = false;
		});
	var player = {
		id: id,
		side: side,
		name: String(name || 'Ant').slice(0, 16),
		ant: null,
		respawn: 0,
		follow: null,		//steps to the yellow ant, for those it leads
		follow_from: -1,
		show_scent: false,
		messages: []
	};
	this.players[id] = player;
	this.hatch(player);
	return player;
};

//The player's ant stays, as one of the others.
Sim.prototype.removePlayer = function(id){
	if(!Object.prototype.hasOwnProperty.call(this.players, id))
		return;
	var player = this.players[id], ant = player.ant;
	this.release(player);
	if(ant){
		ant.player = null;
		ant.hp = Math.min(ant.hp, HP[ant.kind]);
		ant.path = null;
		ant.target = -1;
	}
	delete this.players[id];
};

//gives a player a new yellow ant, next to the queen
Sim.prototype.hatch = function(player){
	//next to the queen, not hidden behind her
	var home = this.colonies[player.side].home, tile = this.colonies[player.side].queen.at;
	for(var i = LAYER, count = 0; i < CELLS; i++)
		if(home[i] === 2 && this.link[i] < 0 && this.pick(++count) === 0)
			tile = i;
	var ant = this.addAnt(player.side, WORKER, tile);
	ant.player = player.id;
	ant.hp += PLAYER_BONUS_HP;
	ant.energy = 100;
	ant.act = -1;		//tile where a double click asked for something
	player.ant = ant;
	player.follow_from = -1;
	this.indexAnts();
};

//a message for one player
Sim.prototype.tell = function(id, text){
	var player = this.players[id];
	if(!player)
		return;
	player.messages.push({id: this.next_id++, text: text});
	if(player.messages.length > 5)
		player.messages.shift();
};

//everybody on a side
Sim.prototype.say = function(side, text){
	var sim = this;
	this.playersOf(side).forEach(function(player){ sim.tell(player.id, text); });
};

/*
 * Food
 */

Sim.prototype.putFood = function(i){
	if(this.food[i] || !this.passable(i))
		return false;
	this.food[i] = 1;
	if(under(i))
		this.colonies[nestOf(i)].stored++;
	else
		this.surface_food++;
	this.version.food++;
	return true;
};

Sim.prototype.takeFood = function(i){
	if(!this.food[i])
		return false;
	this.food[i] = 0;
	if(under(i))
		this.colonies[nestOf(i)].stored--;
	else
		this.surface_food--;
	this.version.food++;
	return true;
};

//Food comes in piles, one on each side of the map so that nobody is lucky.
Sim.prototype.growFood = function(){
	var x = 4 + this.pick(W / 2 - 6), y = 4 + this.pick(H - 8);
	for(var n = 0; n < 22; n++){
		var fx = this.normal(x, 2.2), fy = this.normal(y, 2.2);
		if(fx < 1 || fx >= W / 2 || fy < 1 || fy >= H - 1)
			continue;
		var left = fy * W + fx, right = fy * W + W - 1 - fx;
		if(this.link[left] < 0) this.putFood(left);
		if(this.link[right] < 0) this.putFood(right);
	}
};

//The colony eats one piece from its store.
Sim.prototype.eatStored = function(side){
	if(this.colonies[side].stored < 1)
		return false;
	//Both nests from their outer edge in, or one of them keeps more room for
	//food around the queen than the other.
	var start = this.pick(H);
	for(var n = 0; n < H; n++){
		var row = (H + (start + n) % H) * W;
		for(var x = 0; x < W / 2; x++){
			var tile = row + (side === RED ? W - 1 - x : x);
			if(this.food[tile])
				return this.takeFood(tile);
		}
	}
	return false;
};

/*
 * Finding the way
 */

//Fills out with the number of steps from every tile to the nearest goal, or
//-1 where there is no way. Ants follow it by stepping to a lower number.
Sim.prototype.fill = function(out, goals){
	var queue = this.queue, head = 0, tail = 0, i, d, n;
	out.fill(-1);
	for(i = 0; i < goals.length; i++){
		out[goals[i]] = 0;
		queue[tail++] = goals[i];
	}
	while(head < tail){
		i = queue[head++];
		n = this.link[i];
		if(n >= 0 && out[n] < 0){
			out[n] = out[i] + 1;
			queue[tail++] = n;
		}
		for(d = 0; d < 8; d++){
			n = this.step(i, d);
			if(n >= 0 && out[n] < 0){
				out[n] = out[i] + 1;
				queue[tail++] = n;
			}
		}
	}
};

Sim.prototype.updateFields = function(){
	this.fields_stale = false;
	for(var s = 0; s < 2; s++){
		var colony = this.colonies[s];
		if(!colony)
			continue;
		this.fill(colony.home, [colony.queen.at]);
		this.fill(colony.exit, this.entrances.filter(function(e){
			return e.side === s;
		}).map(function(e){ return e.top; }));
	}
	for(var id in this.players)
		this.players[id].follow_from = -1;
};

//Shortest way from one tile to another as a list of tiles without the first,
//or null. With dig set the way may lead through dirt, which costs extra.
Sim.prototype.findPath = function(from, to, dig){
	if(from === to)
		return [];
	var cost = this.cost, came = this.came, open = [], sim = this;
	cost.fill(Infinity);
	cost[from] = 0;
	came[from] = -1;

	//a small binary heap of [cost, tile]
	function push(c, i){
		var k = open.push([c, i]) - 1;
		while(k > 0){
			var parent = (k - 1) >> 1;
			if(open[parent][0] <= open[k][0]) break;
			var swap = open[parent]; open[parent] = open[k]; open[k] = swap;
			k = parent;
		}
	}
	function pop(){
		var top = open[0], last = open.pop(), k = 0;
		if(open.length){
			open[0] = last;
			for(;;){
				var a = 2 * k + 1, b = a + 1, least = k;
				if(a < open.length && open[a][0] < open[least][0]) least = a;
				if(b < open.length && open[b][0] < open[least][0]) least = b;
				if(least === k) break;
				var swap = open[least]; open[least] = open[k]; open[k] = swap;
				k = least;
			}
		}
		return top;
	}
	function reach(i, n, c){
		if(c < cost[n]){
			cost[n] = c;
			came[n] = i;
			push(c, n);
		}
	}

	push(0, from);
	while(open.length){
		var top = pop(), i = top[1];
		if(top[0] > cost[i])
			continue;
		if(i === to){
			var path = [];
			for(; i !== from; i = came[i])
				path.push(i);
			return path.reverse();
		}
		if(this.link[i] >= 0)
			reach(i, this.link[i], cost[i] + 1);
		for(var d = 0; d < 8; d++){
			var n = this.step(i, d);
			if(n >= 0)
				reach(i, n, cost[i] + (d > 3 ? 1.414 : 1));
			else if(dig && (n = sim.step(i, d, true)) >= 0)
				reach(i, n, cost[i] + 3);
		}
	}
	return null;
};

//the closest open tile to one that is blocked
Sim.prototype.nearestOpen = function(i){
	if(this.passable(i))
		return i;
	for(var r = 1; r < 12; r++){
		var best = -1, best_distance = Infinity;
		for(var dy = -r; dy <= r; dy++)
			for(var dx = -r; dx <= r; dx++){
				var x = xOf(i) + dx, y = yOf(i) + dy, n = y * W + x;
				if(!inside(x, y) || under(n) !== under(i) || !this.passable(n))
					continue;
				if(dx * dx + dy * dy < best_distance){
					best = n;
					best_distance = dx * dx + dy * dy;
				}
			}
		if(best >= 0)
			return best;
	}
	return -1;
};

/*
 * Walking
 */

Sim.prototype.walkTo = function(ant, n){
	if(n === this.link[ant.at]){
		ant.at = n;		//through the entrance
		return;
	}
	ant.next = n;
	ant.gone = 0;
	var dx = xOf(n) - xOf(ant.at), dy = yOf(n) - yOf(ant.at);
	for(var d = 0; d < 8; d++)
		if(DX[d] === dx && DY[d] === dy)
			ant.dir = d;
};

//Returns true when the ant stands on a tile and can decide what to do.
Sim.prototype.walk = function(ant, speed){
	if(ant.next < 0)
		return true;
	ant.gone += speed;
	if(ant.gone < (ant.dir > 3 ? TILE * 1.414 : TILE))
		return false;
	ant.at = ant.next;
	ant.next = -1;
	ant.gone = 0;
	return true;
};

//One step to a lower number of a field. Picks between equals at random, which
//keeps the ants from walking in a single line.
Sim.prototype.descend = function(ant, field){
	var here = field[ant.at], best = -1, count = 0, n = this.link[ant.at];
	if(here <= 0)
		return false;
	if(n >= 0 && field[n] >= 0 && field[n] < here){
		this.walkTo(ant, n);
		return true;
	}
	for(var d = 0; d < 8; d++){
		n = this.step(ant.at, d);
		if(n >= 0 && field[n] >= 0 && field[n] < here && this.pick(++count) === 0)
			best = n;
	}
	if(best < 0)
		return false;
	this.walkTo(ant, best);
	return true;
};

//Mostly straight on, sometimes turning. keep(tile) can rule tiles out.
Sim.prototype.wander = function(ant, keep){
	if(this.random() < 0.25)
		ant.heading = this.pick(8);
	for(var tries = 0; tries < 10; tries++){
		var n = this.step(ant.at, ant.heading);
		if(n >= 0 && (!keep || keep(n))){
			this.walkTo(ant, n);
			return true;
		}
		ant.heading = this.pick(8);
	}
	return false;
};

//One step towards a tile that can be seen, around small obstacles.
Sim.prototype.approach = function(ant, target){
	if(this.random() < 0.12)
		return this.wander(ant);
	var best = -1, best_distance = Infinity;
	for(var d = 0; d < 8; d++){
		var n = this.step(ant.at, d);
		if(n < 0)
			continue;
		var dx = xOf(n) - xOf(target), dy = yOf(n) - yOf(target);
		var distance = dx * dx + dy * dy + this.random() * 0.5;
		if(distance < best_distance){
			best = n;
			best_distance = distance;
		}
	}
	if(best >= 0)
		this.walkTo(ant, best);
	return best >= 0;
};

/*
 * One tick
 */

Sim.prototype.tick = function(){
	if(this.over || this.paused)
		return;
	this.now++;
	if(this.fields_stale)
		this.updateFields();
	this.indexAnts();

	var i, s;
	this.fight();
	if(this.over)
		return;
	for(i = 0; i < this.ants.length; i++){
		var ant = this.ants[i];
		if(ant.player !== null)
			this.runPlayer(ant);
		else if(ant.kind !== QUEEN)
			this.runAnt(ant);
	}
	this.runSpider();
	for(s = 0; s < 2; s++)
		this.runColony(this.colonies[s]);
	if(!this.experiment && this.now % TPS === 0 && this.surface_food < 60)
		this.growFood();
};

//lists the ants on every tile, for finding neighbors
Sim.prototype.indexAnts = function(){
	this.first.fill(-1);
	for(var i = 0; i < this.ants.length; i++){
		var ant = this.ants[i];
		ant.after = this.first[ant.at];
		this.first[ant.at] = i;
	}
};

//calls each(ant) for the ants on or next to a tile, until it returns true
Sim.prototype.neighbors = function(tile, each){
	for(var dy = -1; dy <= 1; dy++)
		for(var dx = -1; dx <= 1; dx++){
			var x = xOf(tile) + dx, y = yOf(tile) + dy, n = y * W + x;
			if(!inside(x, y) || under(n) !== under(tile))
				continue;
			for(var i = this.first[n]; i >= 0; i = this.ants[i].after)
				if(each(this.ants[i]))
					return;
		}
};

Sim.prototype.fight = function(){
	var sim = this, spider = this.spider, dead = false;
	for(var i = 0; i < this.ants.length; i++){
		var ant = this.ants[i], foe = null;
		this.neighbors(ant.at, function(other){
			if(other.side === ant.side || other.hp <= 0)
				return false;
			//The weakest, but a queen only once her guards are down. Not simply
			//the first one found: that favors the side that comes from the left.
			if(!foe || (other.kind !== QUEEN && (foe.kind === QUEEN || other.hp < foe.hp)))
				foe = other;
			return false;
		});
		if(!foe && spider && apart(ant.at, spider.at) <= 1)
			foe = spider;
		ant.fighting = !!foe;
		//an ant killed in this round still gets its blow in: nobody goes first
		if(!foe || (this.now + ant.id) % 10)
			continue;
		var damage = DAMAGE[ant.kind] + (ant.player !== null ? PLAYER_BONUS_DAMAGE : 0);
		damage *= 0.5 + this.colonies[ant.side].health / 200;	//hungry ants fight badly
		foe.hp -= damage * (0.5 + this.random());
		if(foe.hp <= 0)
			dead = true;
	}
	if(spider && this.now % 10 === 0 && !spider.rest){
		var prey = null, count = 0;
		this.neighbors(spider.at, function(ant){
			if(sim.pick(++count) === 0) prey = ant;
			return false;
		});
		if(prey){
			prey.hp -= SPIDER_DAMAGE * (0.5 + this.random());
			if(prey.hp <= 0){
				dead = true;
				spider.rest = 3 * TPS;
				if(prey.player !== null)
					this.tell(prey.player, 'The spider ate you!');
			}
		}
	}
	if(dead)
		this.bury();
};

Sim.prototype.bury = function(){
	var sim = this, spider = this.spider;
	if(spider && spider.hp <= 0){
		for(var n = 0; n < 60 && spider.at >= 0; n++){
			var x = xOf(spider.at) + this.pick(5) - 2, y = yOf(spider.at) + this.pick(5) - 2;
			if(inside(x, y) && y < H && this.link[y * W + x] < 0 && n < 14)
				this.putFood(y * W + x);
		}
		this.spider = null;
		this.spider_due = this.now + 60 * TPS;
		this.say(BLACK, 'The spider is dead. It left food behind.');
		this.say(RED, 'The spider is dead. It left food behind.');
	}
	this.ants = this.ants.filter(function(ant){
		if(ant.hp > 0)
			return true;
		if(ant.food && sim.link[ant.at] < 0)
			sim.putFood(ant.at);
		if(ant.kind === QUEEN){
			sim.over = true;
			sim.winner = 1 - ant.side;
		} else if(ant.player !== null){
			var player = sim.players[ant.player];
			player.ant = null;
			player.respawn = 3 * TPS;
			sim.ants.forEach(function(other){	//those on a raid go on
				if(other.leader === player.id && !other.raiding) other.leader = null;
			});
			sim.tell(player.id, 'You died, but the colony lives on. A new yellow ant is on its way.');
		}
		return false;
	});
	this.indexAnts();
};

/*
 * What the ants do by themselves
 */

Sim.prototype.runAnt = function(ant){
	if(!this.walk(ant, SPEED.ant) || ant.fighting)
		return;
	var colony = this.colonies[ant.side];

	//in its own nest, an ant recovers
	if(under(ant.at) && ant.hp < HP[ant.kind] && colony.health > 30)
		ant.hp = Math.min(HP[ant.kind], ant.hp + 0.5);

	if(ant.raiding)
		return this.runRaider(ant);
	if(ant.leader !== null)
		return this.runRecruit(ant);
	//strayed into the other nest, or anywhere it can not get home from
	if(colony.home[ant.at] < 0){
		this.wander(ant);
		return;
	}
	if(ant.food)
		return this.runCarrier(ant, colony);
	if(ant.kind === SOLDIER)
		return this.runSoldier(ant, colony);
	if(ant.job === 'dig')
		return this.runDigger(ant, colony);
	if(ant.job === 'nurse')
		return this.runNurse(ant, colony);
	this.runForager(ant, colony);
};

Sim.prototype.runCarrier = function(ant, colony){
	var home = colony.home[ant.at];
	if(!under(ant.at)){
		//the way back, for others to follow
		colony.trail[ant.at] = Math.min(255, colony.trail[ant.at] + 60);
	} else if(this.link[ant.at] < 0 && !this.food[ant.at] && (home <= 1 || (home <= 7 && this.random() < 0.4))){
		this.putFood(ant.at);
		ant.food = false;
		return;
	}
	if(!this.descend(ant, colony.home)){
		this.wander(ant);	//all full around the queen
	}
};

Sim.prototype.runForager = function(ant, colony){
	var here = ant.at;
	if(under(here)){
		if(!this.descend(ant, colony.exit))
			this.wander(ant);
		return;
	}
	if(this.food[here]){
		this.takeFood(here);
		ant.food = true;
		return;
	}
	var d, n, food = this.seeFood(here, 4);
	if(food >= 0){
		this.approach(ant, food);
		return;
	}
	//follow a trail, away from home
	if(this.random() < 0.93){
		var total = 0, best = -1;
		for(d = 0; d < 8; d++){
			n = this.step(here, d);
			if(n < 0 || colony.trail[n] < 6 || colony.home[n] <= colony.home[here])
				continue;
			total += colony.trail[n];
			if(this.random() * total < colony.trail[n])
				best = n;
		}
		if(best >= 0){
			this.walkTo(ant, best);
			return;
		}
	}
	this.wander(ant);
};

Sim.prototype.seeFood = function(from, radius){
	var best = -1, best_distance = Infinity;
	for(var dy = -radius; dy <= radius; dy++)
		for(var dx = -radius; dx <= radius; dx++){
			var x = xOf(from) + dx, y = yOf(from) + dy, i = y * W + x;
			if(x < 0 || x >= W || y < 0 || y >= H || !this.food[i])
				continue;
			var distance = dx * dx + dy * dy + this.random() * 0.5;	//no side of the map is favored
			if(distance < best_distance){
				best = i;
				best_distance = distance;
			}
		}
	return best;
};

Sim.prototype.runNurse = function(ant, colony){
	if(this.random() < 0.3)
		return;		//busy with the brood
	if(colony.home[ant.at] > 5)
		this.descend(ant, colony.home);
	else
		this.wander(ant, function(n){ return colony.home[n] >= 0 && colony.home[n] <= 5; });
};

//Half of the soldiers guard the queen, the others the entrance.
Sim.prototype.runSoldier = function(ant, colony){
	if(ant.guard){
		if(colony.home[ant.at] > 6)
			this.descend(ant, colony.home);
		else if(this.random() < 0.5)
			this.wander(ant, function(n){ return colony.home[n] >= 0 && colony.home[n] <= 6; });
	} else if(under(ant.at) || colony.exit[ant.at] > 9){
		if(!this.descend(ant, colony.exit))
			this.wander(ant);
	} else {
		this.wander(ant, function(n){ return colony.exit[n] <= 9; });
	}
};

Sim.prototype.runDigger = function(ant, colony){
	if(!under(ant.at)){
		this.descend(ant, colony.home);
		return;
	}
	if(ant.target >= 0 && this.terrain[ant.target] !== DIRT){
		ant.target = -1;
		ant.path = null;
	}
	if(ant.target < 0){
		this.chooseDig(ant, colony);
		if(ant.target < 0){
			this.runNurse(ant, colony);
			return;
		}
	}
	if(ant.path && ant.path.length){
		var n = ant.path.shift();
		if(this.passable(n)){
			this.walkTo(ant, n);
		} else {
			ant.target = -1;
			ant.path = null;
		}
		return;
	}
	if(++ant.work >= DIG_TICKS){
		this.carve(ant.target);
		ant.target = -1;
		ant.path = null;
	}
};

Sim.prototype.chooseDig = function(ant, colony){
	ant.work = 0;
	ant.path = null;
	var i, n, d, sim = this;

	//first join up any entrance that leads nowhere yet
	for(i = 0; i < this.entrances.length; i++){
		var e = this.entrances[i];
		if(e.side !== colony.side || colony.home[e.bottom] >= 0)
			continue;
		var way = this.findPath(colony.queen.at, e.bottom, true) || [];
		way = way.filter(function(t){ return sim.terrain[t] === DIRT && under(t); });
		if(way.length)
			return this.aimDig(ant, way[0]);
	}
	//otherwise make room, but not much more than needed
	if(colony.tunnels > 60 + 2 * this.count(colony.side))
		return;
	for(var tries = 0; tries < 60; tries++){
		i = (H + 2 + this.pick(H - 4)) * W + colony.side * W / 2 + 1 + this.pick(W / 2 - 2);
		if(!this.diggable(i))
			continue;
		//next to exactly one tunnel, so that they become passages and not a cave
		var open = 0, straight = 0;
		for(d = 0; d < 8; d++){
			n = (yOf(i) + DY[d]) * W + xOf(i) + DX[d];
			if(this.terrain[n] === TUNNEL){
				open++;
				if(d < 4 && colony.home[n] >= 0) straight++;
			}
		}
		if(straight === 1 && open <= 3)
			return this.aimDig(ant, i);
	}
};

Sim.prototype.aimDig = function(ant, target){
	for(var d = 0; d < 4; d++){
		var n = (yOf(target) + DY[d]) * W + xOf(target) + DX[d];
		if(!under(n) || n >= CELLS || !this.passable(n))
			continue;
		var path = this.findPath(ant.at, n);
		if(path){
			ant.target = target;
			ant.path = path;
			return;
		}
	}
};

Sim.prototype.runRecruit = function(ant){
	var player = this.players[ant.leader], leader = player && player.ant;
	if(!leader)
		return;
	if(player.follow_from !== leader.at){
		player.follow = player.follow || new Int16Array(CELLS);
		this.fill(player.follow, [leader.at]);
		player.follow_from = leader.at;
	}
	if(player.follow[ant.at] > 2)
		this.descend(ant, player.follow);
	else if(this.random() < 0.1)
		this.wander(ant);
};

Sim.prototype.runRaider = function(ant){
	var target = this.colonies[1 - ant.side];
	if(target.home[ant.at] < 0)
		this.wander(ant);
	else if(!this.descend(ant, target.home) && this.random() < 0.3)
		this.wander(ant);
};

/*
 * The yellow ant: only does what the player says
 */

Sim.prototype.runPlayer = function(ant){
	var colony = this.colonies[ant.side];
	if(ant.next < 0 && under(ant.at) && nestOf(ant.at) === ant.side && this.now % TPS === 0)
		ant.hp = Math.min(HP[ant.kind] + PLAYER_BONUS_HP, ant.hp + 1);

	if(ant.energy <= 0){
		if(this.now % TPS === 0){
			ant.hp -= 1;
			if(ant.hp <= 0)
				return this.bury();
		}
	}
	//a hungry ant is fed by the others, from the store
	if(ant.energy < HUNGRY / 2 && this.now % TPS === 0 && colony.stored > 0){
		var fed = false;
		this.neighbors(ant.at, function(other){
			return fed = other.side === ant.side && other.player === null && other.kind !== QUEEN;
		});
		if(fed && this.eatStored(ant.side)){
			ant.energy = Math.min(100, ant.energy + MEAL);
			this.tell(ant.player, 'You were hungry. Another ant fed you.');
		}
	}

	if(!this.walk(ant, SPEED.player))
		return;
	if(ant.path && ant.path.length){
		var n = ant.path[0];
		if(!this.passable(n)){
			if(!ant.digs || !this.diggable(n)){
				ant.path = null;
				ant.act = -1;
				return;
			}
			if(++ant.work < PLAYER_DIG_TICKS)
				return;
			ant.work = 0;
			this.carve(n);
		}
		ant.path.shift();
		this.walkTo(ant, n);
		ant.energy = Math.max(0, ant.energy - 0.12);
		//carrying food home leaves a trail, just like the others do
		if(ant.food && !under(ant.at))
			colony.trail[ant.at] = Math.min(255, colony.trail[ant.at] + 90);
		return;
	}
	ant.path = null;
	if(ant.hole){
		ant.hole = false;
		if(under(ant.at))
			this.tell(ant.player, 'Double-click the grass at the top of your nest to dig a way out.');
		else
			this.digEntrance(ant);
	}
	if(ant.breakout >= 0){
		if(ant.at === ant.breakout + W && ++ant.work < PLAYER_DIG_TICKS)
			return;
		if(ant.at === ant.breakout + W)
			this.breakThrough(ant, ant.breakout);
		ant.breakout = -1;
		ant.work = 0;
	}
	if(ant.act >= 0){
		if(ant.act === ant.at)
			this.act(ant);
		ant.act = -1;
	}
};

//What a double click means depends on where it was.
Sim.prototype.act = function(ant){
	var here = ant.at;
	if(this.link[here] >= 0){
		ant.at = this.link[here];
	} else if(this.food[here] && ant.energy < HUNGRY){
		this.takeFood(here);
		ant.energy = Math.min(100, ant.energy + MEAL);
		this.tell(ant.player, 'You ate the food.');
	} else if(this.food[here] && !ant.food){
		this.takeFood(here);
		ant.food = true;
		this.tell(ant.player, 'You picked up food. Double-click in your nest to put it down.');
	} else if(this.food[here]){
		this.tell(ant.player, 'There is already food here.');
	} else if(ant.food && under(here)){
		this.putFood(here);
		ant.food = false;
	} else if(ant.act_food){
		this.tell(ant.player, 'Another ant was here first. The food is gone.');
	}
	//Nothing more: outside, people double-click just to walk.
};

//The other way: digging up out of the nest. The hole comes out above the tunnel.
Sim.prototype.breakThrough = function(ant, bottom){
	var side = ant.side, own = this.entrances.filter(function(e){ return e.side === side; }), sim = this;
	if(this.link[bottom] >= 0)
		return;
	if(own.length >= MAX_ENTRANCES)
		return this.tell(ant.player, 'Your nest has enough entrances.');
	var x = xOf(bottom) % (W / 2) * 2, y = yOf(own[0].top);
	for(var n = 0; n < 2 * H; n++){
		var row = y + (n % 2 ? 1 : -1) * Math.ceil(n / 2);
		for(var dx = 0; dx < 2; dx++){
			var top = row * W + x + dx;
			if(row < 1 || row > H - 2 || !this.passable(top) || this.entrances.some(function(e){ return apart(e.top, top) <= 2; }))
				continue;
			this.takeFood(top);
			this.addEntrance(side, top);
			return sim.tell(ant.player, 'You broke through! A new entrance. Double-click on it to go out.');
		}
	}
	this.tell(ant.player, 'You can not dig here.');
};

Sim.prototype.digEntrance = function(ant){
	var here = ant.at, x = xOf(here), y = yOf(here), side = ant.side;
	var near = this.entrances.some(function(e){ return apart(e.top, here) <= 2; });
	var own = this.entrances.filter(function(e){ return e.side === side; });
	var bottom = H * W + this.columnFor(side, x);
	if(near || x < 1 || y < 1 || x > W - 2 || y > H - 2)
		this.tell(ant.player, 'You can not dig here.');
	else if(own.length >= MAX_ENTRANCES)
		this.tell(ant.player, 'Your nest has enough entrances.');
	else if(this.link[bottom] >= 0)
		this.tell(ant.player, 'There is already a way in right below here. Try more to the left or right.');
	else {
		this.takeFood(here);
		this.addEntrance(side, here);
		this.tell(ant.player, 'A new entrance! Your diggers will join it to the nest.');
	}
};

/*
 * The spider
 */

Sim.prototype.runSpider = function(){
	var spider = this.spider;
	if(!spider){
		if(!this.experiment && this.now >= this.spider_due)
			this.addSpider(this.nearestOpen(W / 2 - 1 + this.pick(2)));
		return;
	}
	if(spider.rest){
		spider.rest--;
		return;
	}
	if(!this.walk(spider, SPEED.spider))
		return;
	var prey = -1, closest = 6, equals = 1;
	for(var i = 0; i < this.ants.length; i++){
		//between equals at random, or it would mostly hunt the older colony
		var distance = apart(this.ants[i].at, spider.at);
		if(distance < closest || distance === closest && distance < 6 && this.pick(++equals) === 0){
			if(distance < closest) equals = 1;
			closest = distance;
			prey = this.ants[i].at;
		}
	}
	if(prey < 0)
		this.wander(spider);
	else if(closest > 1)
		this.approach(spider, prey);
};

Sim.prototype.addSpider = function(tile){
	if(tile < 0 || under(tile))
		return;
	this.spider = {side: SPIDER, at: tile, next: -1, gone: 0, dir: 1, heading: 1, hp: SPIDER_HP, rest: 0};
};

/*
 * The colony
 */

//ants of a side, not counting the queen and yellow ants
Sim.prototype.count = function(side, kind){
	var n = 0;
	for(var i = 0; i < this.ants.length; i++){
		var ant = this.ants[i];
		if(ant.side === side && ant.kind !== QUEEN && ant.player === null && (kind === undefined || ant.kind === kind))
			n++;
	}
	return n;
};

Sim.prototype.runColony = function(colony){
	var side = colony.side, i;
	var ants = this.count(side);

	//eating
	colony.hunger += (ants + 2) * 0.0004;
	if(colony.hunger >= 1){
		colony.hunger -= 1;
		if(this.eatStored(side)){
			colony.health = Math.min(100, colony.health + 2);
		} else {
			colony.health = Math.max(0, colony.health - 3);
			if(this.now - colony.starved > 30 * TPS || !colony.starved){
				colony.starved = this.now;
				this.say(side, 'Your nest is out of food!');
			}
			if(colony.health === 0)
				this.starve(side);
		}
	}

	//eggs
	var computer = !this.playersOf(side).length;
	var rate = computer ? this.level : 1;
	colony.egg += rate;
	if(colony.egg >= EGG_TICKS && colony.stored > 2 && colony.health > 25 && colony.brood.length < MAX_BROOD && ants + colony.brood.length < Math.min(MAX_ANTS, colony.tunnels)){
		colony.egg = 0;
		this.eatStored(side);
		var spot = colony.queen.at;
		for(i = 0; i < 6; i++){
			var n = this.step(spot, this.pick(8));
			if(n >= 0) spot = n;
		}
		colony.brood.push({
			tile: spot,
			age: 0,
			kind: this.random() * 100 < colony.soldiers ? SOLDIER : WORKER
		});
	}

	//growing up, faster with nurses
	var nurses = 0;
	for(i = 0; i < this.ants.length; i++)
		if(this.ants[i].side === side && this.ants[i].job === 'nurse' && this.ants[i].kind === WORKER && this.ants[i].player === null)
			nurses++;
	var growth = 0.6 + Math.min(1.4, colony.brood.length ? nurses / colony.brood.length : 0);
	for(i = colony.brood.length - 1; i >= 0; i--){
		var egg = colony.brood[i];
		egg.age += growth;
		if(egg.age >= GROW_TICKS){
			colony.brood.splice(i, 1);
			this.addAnt(side, egg.kind, egg.tile);
		}
	}

	this.playersOf(side).forEach(function(player){
		if(!player.ant && --player.respawn <= 0)
			this.hatch(player);
	}, this);

	if(this.now % TPS === side){
		for(i = 0; i < LAYER; i++)
			colony.trail[i] = colony.trail[i] < 1 ? 0 : colony.trail[i] * 0.97;
		this.assignJobs(colony);
	}
	if(computer && !this.experiment && this.now % (5 * TPS) === 0)
		this.think(colony);
};

Sim.prototype.starve = function(side){
	for(var i = this.ants.length - 1; i >= 0; i--){
		var ant = this.ants[i];
		if(ant.side === side && ant.kind !== QUEEN && ant.player === null){
			ant.hp = 0;
			this.bury();
			return;
		}
	}
	//nobody left to feed her
	this.colonies[side].queen.hp -= 10;
	if(this.colonies[side].queen.hp <= 0)
		this.bury();
};

//Moves workers between jobs until the shares match the behavior control.
Sim.prototype.assignJobs = function(colony){
	var jobs = {forage: [], dig: [], nurse: []}, total = 0;
	this.ants.forEach(function(ant){
		if(ant.side === colony.side && ant.kind === WORKER && ant.player === null && ant.leader === null && !ant.raiding){
			jobs[ant.job].push(ant);
			total++;
		}
	});
	var want = {
		dig: Math.round(total * colony.behavior.dig / 100),
		nurse: Math.round(total * colony.behavior.nurse / 100)
	};
	want.forage = Math.max(0, total - want.dig - want.nurse);
	var spare = [], job;
	for(job in jobs)
		while(jobs[job].length > want[job])
			spare.push(jobs[job].pop());
	for(job in jobs)
		while(jobs[job].length < want[job] && spare.length){
			var ant = spare.pop();
			ant.job = job;
			ant.target = -1;
			ant.path = null;
			jobs[job].push(ant);
		}
};

//The computer's decisions, every five seconds.
Sim.prototype.think = function(colony){
	var side = colony.side, ants = this.count(side), soldiers = this.count(side, SOLDIER);
	if(colony.stored < 6)
		colony.behavior = {forage: 80, dig: 5, nurse: 15};
	else if(colony.tunnels < ants + colony.brood.length + 10)
		colony.behavior = {forage: 50, dig: 30, nurse: 20};
	else
		colony.behavior = {forage: 60, dig: 10, nurse: 30};
	colony.soldiers = ants < 16 ? 15 : 45;

	var enemies = this.ants.some(function(ant){
		return ant.side !== side && under(ant.at) && nestOf(ant.at) === side;
	});
	if(enemies){
		//everybody home
		this.ants.forEach(function(ant){
			if(ant.side === side) ant.raiding = false;
		});
		return;
	}
	var need = Math.round(16 / this.level);
	if(soldiers < need || this.now < FIRST_RAID / this.level || (colony.raided && this.now - colony.raided < RAID_TICKS / this.level))
		return;
	colony.raided = this.now;
	var sent = 0;
	this.ants.forEach(function(ant){
		if(ant.side === side && ant.kind === SOLDIER && sent < soldiers - 3){
			ant.raiding = true;
			sent++;
		}
	});
	this.say(1 - side, (side === RED ? 'Red' : 'Black') + ' soldiers are marching on your nest!');
};

/*
 * What players can ask for. Everything is checked: it may come from another player's browser.
 */

Sim.prototype.command = function(id, command){
	if(this.over || !command || !Object.prototype.hasOwnProperty.call(this.players, id))
		return;
	var player = this.players[id], colony = this.colonies[player.side], ant = player.ant, tile = -1;
	var x = Math.floor(Number(command.x)), y = Math.floor(Number(command.y));
	if(inside(x, y))
		tile = y * W + x;

	switch(command.type){
	case 'move':
		if(ant && tile >= 0){
			tile = this.nearestOpen(tile);
			this.send(ant, tile, false);
			ant.act = ant.breakout = -1;
			ant.hole = false;
		}
		break;
	case 'act':
		if(ant && tile >= 0){
			ant.breakout = -1;
			ant.hole = false;
			//the top of the nest: dig up to it, then through it
			var local = x % (W / 2);
			if(y === H && this.terrain[tile] === DIRT && nestOf(tile) === player.side && under(ant.at) && local > 0 && local < W / 2 - 1){
				this.send(ant, tile + W, true);
				ant.act = -1;
				if(ant.path) ant.breakout = tile;
				break;
			}
			var dirt = this.diggable(tile);
			if(!dirt)
				tile = this.nearestOpen(tile);
			this.send(ant, tile, dirt);
			ant.act = ant.path && !dirt ? tile : -1;
			ant.act_food = !!this.food[tile];	//it may be gone when we get there
		}
		break;
	case 'dig':		//a new entrance, right where the ant is
		if(ant){
			ant.path = null;
			ant.act = ant.breakout = -1;
			ant.hole = true;
		}
		break;
	case 'behavior':
		var f = Number(command.forage), d = Number(command.dig), n = Number(command.nurse);
		if(f >= 0 && d >= 0 && n >= 0 && f + d + n > 0 && isFinite(f + d + n)){
			var scale = 100 / (f + d + n);
			colony.behavior = {forage: f * scale, dig: d * scale, nurse: n * scale};
		}
		break;
	case 'soldiers':
		if(isFinite(Number(command.percent)))
			colony.soldiers = Math.max(0, Math.min(100, Number(command.percent)));
		break;
	case 'recruit':
		if(ant)
			this.recruit(player, Math.max(1, Math.min(20, Math.floor(Number(command.count)) || 5)));
		break;
	case 'release':
		this.release(player);
		break;
	case 'attack':
		this.attack(player);
		break;
	case 'exchange':
		this.exchange(player, Number(command.id));
		break;
	case 'scent':
		player.show_scent = !!command.on;
		break;
	case 'place':
		if(this.experiment && tile >= 0)
			this.place(command.what, tile);
		break;
	}
};

Sim.prototype.send = function(ant, tile, digs){
	ant.work = 0;
	ant.digs = digs;
	ant.path = tile < 0 ? null : this.findPath(ant.next >= 0 ? ant.next : ant.at, tile, digs);
	if(!ant.path)
		this.tell(ant.player, 'There is no way to get there.');
};

Sim.prototype.recruit = function(player, wanted){
	var leader = player.ant, home = this.colonies[player.side].home;
	function distance(ant){
		var near = apart(ant.at, leader.at);
		return near < 999 ? near : 100 + Math.abs(home[ant.at] - home[leader.at]);
	}
	var free = this.ants.filter(function(ant){
		return ant.side === player.side && ant.player === null && ant.kind !== QUEEN && ant.leader === null && !ant.raiding;
	}).sort(function(a, b){ return distance(a) - distance(b); }).slice(0, wanted);
	free.forEach(function(ant){
		ant.leader = player.id;
		ant.target = -1;
		ant.path = null;
	});
	this.tell(player.id, free.length ? free.length + (free.length === 1 ? ' ant follows you.' : ' ants follow you.') : 'There is nobody left to recruit.');
};

//Everybody a player leads goes back to work, also from a raid.
Sim.prototype.release = function(player){
	this.ants.forEach(function(ant){
		if(ant.leader === player.id){
			ant.leader = null;
			ant.raiding = false;
		}
	});
};

//Sends the followers into the other nest, without their leader.
Sim.prototype.attack = function(player){
	var sent = 0;
	this.ants.forEach(function(ant){
		if(ant.leader === player.id && !ant.raiding){
			ant.raiding = true;
			sent++;
		}
	});
	this.tell(player.id, sent ? 'Attack! Release calls them back.' : 'Recruit some ants first.');
	if(sent > 4)
		this.say(1 - player.side, (player.side === RED ? 'Red' : 'Black') + ' ants are marching on your nest!');
};

//The yellow ant changes places with another ant of its colony.
Sim.prototype.exchange = function(player, id){
	var me = player.ant, other = null;
	this.ants.forEach(function(ant){
		if(ant.id === id) other = ant;
	});
	if(!me || !other || other.side !== player.side || other.kind === QUEEN || other.player !== null)
		return;
	['at', 'next', 'gone', 'dir', 'food', 'kind'].forEach(function(key){
		var keep = me[key]; me[key] = other[key]; other[key] = keep;
	});
	var hp = me.hp - PLAYER_BONUS_HP;
	me.hp = other.hp + PLAYER_BONUS_HP;
	other.hp = Math.max(1, Math.min(HP[other.kind], hp));
	me.path = other.path = null;
	me.act = other.target = -1;
	this.tell(player.id, me.kind === SOLDIER ? 'You are a soldier now.' : 'You are a worker now.');
};

Sim.prototype.place = function(what, tile){
	//living things can be put next to a rock by clicking on it
	if(/^(black|red|spider)$/.test(what) && !under(tile))
		tile = this.nearestOpen(tile);
	if(tile < 0)
		return;
	switch(what){
	case 'food':
		if(this.link[tile] < 0) this.putFood(tile);
		break;
	case 'black': case 'red':
		var side = what === 'red' ? RED : BLACK;
		if(this.passable(tile) && this.count(side) < MAX_ANTS)
			this.addAnt(side, this.random() < 0.3 ? SOLDIER : WORKER, tile);
		break;
	case 'spider':
		if(!under(tile) && this.passable(tile)) this.addSpider(tile);
		break;
	case 'rock':
		if(!under(tile) && this.link[tile] < 0 && this.passable(tile) && this.first[tile] < 0){
			this.takeFood(tile);
			this.terrain[tile] = FIRST_ROCK + this.pick(ROCKS);
			this.fields_stale = true;
			this.version.map++;
		}
		break;
	case 'clear':
		if(!under(tile)){
			this.takeFood(tile);
			if(!this.passable(tile)){
				this.terrain[tile] = this.pick(GROUNDS);
				this.fields_stale = true;
				this.version.map++;
			}
		} else if(this.diggable(tile)){
			this.carve(tile);
		}
		break;
	}
	this.indexAnts();
};

/*
 * Saving. When the player whose browser runs the game leaves, another one goes
 * on from the last save.
 */

var SAVED = ['level', 'experiment', 'seed', 'now', 'next_id', 'over', 'winner', 'entrances', 'surface_food', 'spider', 'spider_due', 'version'];

var ANT_SAVED = ['id', 'side', 'kind', 'at', 'next', 'gone', 'dir', 'hp', 'food', 'job', 'heading', 'guard', 'leader', 'raiding', 'player'];

function digits(numbers){
	return Array.prototype.map.call(numbers, function(n){ return n.toString(16); }).join('');
}
function fromDigits(text){
	return Array.prototype.map.call(text, function(digit){ return parseInt(digit, 16); });
}

//without: a player to leave out, whose ant becomes a normal one
Sim.prototype.save = function(without){
	var out = {players: [], colonies: []}, sim = this;
	SAVED.forEach(function(key){ out[key] = sim[key]; });
	//tightly packed: it is sent to other browsers all the time
	out.terrain = digits(this.terrain);
	out.food = digits(this.food);
	out.ants = this.ants.map(function(ant){
		var row = ANT_SAVED.map(function(key){
			var value = ant[key];
			if((key === 'player' || key === 'leader') && value === without) return null;
			return typeof value === 'boolean' ? +value : value;
		});
		if(ant.player !== null && ant.player !== without) row.push(ant.energy);
		return row;
	});
	this.colonies.forEach(function(colony){
		var copy = {};
		for(var key in colony)
			if(key !== 'home' && key !== 'exit' && key !== 'queen') copy[key] = colony[key];
		copy.trail = [];		//tile, strength, tile, strength...
		colony.trail.forEach(function(scent, i){
			if(scent >= 1) copy.trail.push(i, Math.round(scent));
		});
		out.colonies.push(copy);
	});
	for(var id in this.players){
		var player = this.players[id];
		if(id === without) continue;
		out.players.push({id: id, side: player.side, name: player.name, respawn: player.respawn, show_scent: player.show_scent});
	}
	return JSON.parse(JSON.stringify(out));	//nothing shared with the running game
};

Sim.load = function(data){
	var sim = new Sim({seed: 1});
	data = JSON.parse(JSON.stringify(data));
	SAVED.forEach(function(key){ sim[key] = data[key]; });
	sim.terrain.set(fromDigits(data.terrain));
	sim.food.set(fromDigits(data.food));
	sim.link.fill(-1);
	sim.entrances.forEach(function(e){
		sim.link[e.top] = e.bottom;
		sim.link[e.bottom] = e.top;
	});
	sim.ants = data.ants.map(function(row){
		var ant = {target: -1, work: 0, path: null, fighting: false};
		ANT_SAVED.forEach(function(key, i){ ant[key] = row[i]; });
		ant.food = !!ant.food;
		ant.guard = !!ant.guard;
		ant.raiding = !!ant.raiding;
		if(ant.player !== null){
			ant.energy = row[ANT_SAVED.length];
			ant.act = -1;
		}
		return ant;
	});
	data.colonies.forEach(function(colony, side){
		for(var key in colony)
			if(key !== 'trail') sim.colonies[side][key] = colony[key];
		for(var i = 0; i < colony.trail.length; i += 2)
			sim.colonies[side].trail[colony.trail[i]] = colony.trail[i + 1];
	});
	sim.players = {};
	data.players.forEach(function(player){
		player.ant = null;
		player.follow = null;
		player.follow_from = -1;
		player.messages = [];
		sim.players[player.id] = player;
	});
	sim.ants.forEach(function(ant){
		ant.path = null;
		ant.target = -1;
		if(ant.kind === QUEEN) sim.colonies[ant.side].queen = ant;
		if(ant.player !== null) sim.players[ant.player].ant = ant;
	});
	//clients must fetch everything again
	sim.version = {map: sim.version.map + 1000, food: sim.version.food + 1000};
	sim.updateFields();
	sim.indexAnts();
	return sim;
};

/*
 * What a player sees. Pass the versions from the last snapshot to leave out
 * the map and the food when they did not change.
 */

Sim.prototype.snapshot = function(id, seen){
	seen = seen || {};
	var sim = this, player = this.players[id], side = player.side, colony = this.colonies[side], me = player.ant, i;

	function place(ant){
		var x = xOf(ant.at) * TILE, y = yOf(ant.at) * TILE;
		if(ant.next >= 0){
			var part = Math.min(1, ant.gone / (ant.dir > 3 ? TILE * 1.414 : TILE));
			x += (xOf(ant.next) - xOf(ant.at)) * TILE * part;
			y += (yOf(ant.next) - yOf(ant.at)) * TILE * part;
		}
		return [Math.round(x), Math.round(y), ant.dir];
	}

	var out = {
		tick: this.now,
		side: side,
		over: this.over,
		winner: this.winner,
		paused: this.paused,
		experiment: this.experiment,
		version: {map: this.version.map, food: this.version.food},
		//id and everything else packed in one number, see Sim.unpack
		ants: [],
		players: Object.keys(this.players).map(function(key){
			var other = sim.players[key];
			return {id: key, side: other.side, name: other.name, ant: other.ant ? other.ant.id : -1};
		}),
		brood: [],
		spider: this.spider ? place(this.spider).concat(this.spider.rest ? 1 : 0) : null,
		colonies: this.colonies.map(function(c){
			return {
				health: Math.round(c.health),
				workers: sim.count(c.side, WORKER),
				soldiers: sim.count(c.side, SOLDIER),
				brood: c.brood.length,
				food: c.stored,
				queen: Math.max(0, Math.ceil(100 * c.queen.hp / HP[QUEEN])),
				queen_at: c.queen.at
			};
		}),
		behavior: colony.behavior,
		soldiers: colony.soldiers,
		messages: player.messages.slice(),
		you: me ? {
			id: me.id,
			at: me.at,
			kind: me.kind,
			energy: Math.round(me.energy),
			food: me.food,
			hp: Math.max(0, Math.round(100 * me.hp / (HP[me.kind] + PLAYER_BONUS_HP))),
			followers: this.ants.filter(function(ant){ return ant.leader === id && !ant.raiding; }).length,
			raiders: this.ants.filter(function(ant){ return ant.leader === id && ant.raiding; }).length,
			goal: me.path && me.path.length ? me.path[me.path.length - 1] : -1
		} : null
	};
	this.ants.forEach(function(ant){
		var p = place(ant);
		//0 on its own, 1 a yellow ant, 2 follows a player, 3 on a raid
		var role = ant.player !== null ? 1 : ant.raiding ? 3 : ant.leader !== null ? 2 : 0;
		out.ants.push(ant.id, (p[0] | p[1] << 11 | p[2] << 22 | ant.side << 25 | ant.kind << 26 |
			(ant.food ? 1 : 0) << 28 | role << 29 | (ant.fighting ? 1 : 0) << 31) >>> 0);
	});
	for(var s = 0; s < 2; s++)
		this.colonies[s].brood.forEach(function(egg){
			out.brood.push([egg.tile, Math.floor(3 * egg.age / GROW_TICKS)]);
		});
	if(seen.map !== this.version.map){
		out.terrain = Array.prototype.map.call(this.terrain, function(t){ return t.toString(16); }).join('');
		out.entrances = this.entrances.map(function(e){ return [e.side, e.top, e.bottom]; });
	}
	if(seen.food !== this.version.food){
		out.food = [];
		for(i = 0; i < CELLS; i++)
			if(this.food[i]) out.food.push(i);
	}
	if(player.show_scent && this.now % 20 === 0){
		out.scent = [];
		for(i = 0; i < LAYER; i++)
			if(colony.trail[i] >= 6) out.scent.push(i, Math.round(colony.trail[i]));
	}
	return out;
};

//the ants of a snapshot as objects
Sim.unpack = function(list){
	var out = [];
	for(var i = 0; i < list.length; i += 2){
		var n = list[i + 1];
		out.push({
			id: list[i],
			x: n & 2047,
			y: n >>> 11 & 2047,
			dir: n >>> 22 & 7,
			side: n >>> 25 & 1,
			kind: n >>> 26 & 3,
			food: !!(n >>> 28 & 1),
			role: n >>> 29 & 3,
			fighting: !!(n >>> 31)
		});
	}
	return out;
};

Sim.W = W;
Sim.H = H;
Sim.TILE = TILE;
Sim.TPS = TPS;
Sim.LAYER = LAYER;
Sim.BLACK = BLACK;
Sim.RED = RED;
Sim.WORKER = WORKER;
Sim.SOLDIER = SOLDIER;
Sim.QUEEN = QUEEN;
Sim.GROUNDS = GROUNDS;
Sim.PLANTS = PLANTS;
Sim.MAX_ANTS = MAX_ANTS;

if(typeof module !== 'undefined' && module.exports)
	module.exports = Sim;
else
	root.Sim = Sim;

})(this);
