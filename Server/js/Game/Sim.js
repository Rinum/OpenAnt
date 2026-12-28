/*
 * This file is part of Open Ant.
 *
 * Open Ant is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * The rules of the game. Nothing here draws or listens to the mouse, so the
 * same file runs in the page and in the tests. The other creatures and the
 * weather are in Nature.js, digging and the rooms of the nests in Nest.js.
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

//terrain on the surface: 0-5 ground, 6-8 plants, 9-14 rocks, 15 a part of a
//boulder, and from 16 on more that grows or lies there and is in nobody's way
var GROUNDS = 6, PLANTS = 3, ROCKS = 6, FIRST_ROCK = GROUNDS + PLANTS, BOULDER = FIRST_ROCK + ROCKS;
var TUFT = 16, FERN = 17, LEAVES = 18, TWIG = 19, PEBBLES = 20, BARE = 21;
//what grows where it is green, and what lies about where it is not
var GREEN = [6, 6, 7, 7, 8, TUFT, TUFT, TUFT, TUFT, FERN, FERN, LEAVES, LEAVES, LEAVES, PEBBLES];
var BROWN = [7, 8, TUFT, LEAVES, TWIG, TWIG, PEBBLES, PEBBLES, PEBBLES, PEBBLES, BARE];
//Boulders cover several tiles. Nobody can lift or cross them.
var BOULDERS = [['##', '##'], ['##', '##'], ['###', '###'], ['.##', '###', '##.'], ['.##.', '####', '.###'],
	['##..', '####', '..##'], ['##.', '###', '.##'], ['.##', '###', '###']];
//terrain underground
var DIRT = 0, TUNNEL = 1;

//Rocks the yellow ant can lift, and what is left there: from three stones to
//two, then one, then none.
var LIFT = {13: 11, 11: 12, 12: -1, 14: -1}, PEBBLE = 12;

var BLACK = 0, RED = 1;
var WORKER = 0, SOLDIER = 1, QUEEN = 2, BREEDER = 3;
var NAMES = ['worker', 'soldier', 'queen', 'breeder'];

//pixels per tick
var SPEED = {player: 7, queen: 3, ant: 4};
var HP = [10, 22, 300, 12], PLAYER_BONUS_HP = 12;
var DAMAGE = [2, 5, 3, 1], PLAYER_BONUS_DAMAGE = 1;

var FULL = 4;				//pieces of food on one tile
var GRIP = 0.1, GRIP_DAMAGE = 8;	//how often a bite is a lucky one, and how much worse it is
var CROWD = 70;				//a computer's nest with so many ants attacks
var MAX_ANTS = 100;			//per colony
var MAX_BROOD = 20;
var MAX_ENTRANCES = 4;
var EGG_TICKS = 90;			//between eggs
var GROW_TICKS = 1000;		//egg to ant, a little faster or slower depending on the nurses
var PLAYER_DIG_TICKS = 8;
var HUNGRY = 50;			//below this the yellow ant eats food instead of lifting it
var MEAL = 40;
var MARK = 30, MOST_MARK = 80;	//below this another ant feeds the yellow ant. The player can move it
var STARVING = 25;			//eats what it carries, or lets others feed it
var GATE_WORK = 400;		//to clear a rock from an entrance, for one ant
var CALL_TICKS = 25 * TPS;	//how long ants answer their captain
var FIRST_RAID = 5 * 60 * TPS;	//the computer leaves you alone this long
var RAID_TICKS = 150 * TPS;	//and then this long between raids

var DX = [0, 0, 1, -1, -1, 1, -1, 1];
var DY = [-1, 1, 0, 0, -1, -1, 1, 1];
//same order as the ant sprites: N S E W NW NE SW SE

function Sim(options){
	options = options || {};
	this.level = options.level || 1;	//how strong the computer plays
	this.experiment = !!options.experiment;
	this.house = !!options.house;		//inside: no rocks and rain, but bug spray
	//one patch of a full game: it goes on after a queen dies, see Yard.js
	this.campaign = !!options.campaign;

	this.seed = (options.seed === undefined ? Math.floor(Math.random() * 4294967296) : options.seed) >>> 0;
	this.now = 0;
	this.landing = -1;		//a side whose queen still looks for a place to dig
	this.next_id = 1;
	this.over = false;
	this.winner = -1;
	this.paused = false;

	this.terrain = new Uint8Array(CELLS);
	this.food = new Uint8Array(CELLS);			//pieces on every tile, up to FULL
	this.link = new Int32Array(CELLS).fill(-1);	//the other end of an entrance
	this.entrances = [];						//{side, top, bottom}
	this.surface_food = 0;
	this.ants = [];
	this.colonies = [];
	this.corpses = [];		//dead ants in the nests: {tile, side, kind, by, age}
	this.players = {};

	//versions let a snapshot leave out what the client already has
	this.version = {map: 1, food: 1, stats: 0};

	this.queue = new Int32Array(CELLS);
	this.came = new Int32Array(CELLS);
	this.cost = new Float64Array(CELLS);
	this.first = new Int32Array(CELLS);	//first ant on a tile, -1 for none
	this.seen = new Int32Array(CELLS);	//for seek
	this.near = new Int32Array(CELLS);
	this.stamp = 0;

	//how many ants each colony has. None: there is no such colony
	var ants = [options.black, options.red].map(function(n){ return n === undefined ? 10 : n; });
	var x = [12, W - 13], y = H / 2;
	this.makeSurface();
	for(var s = 0; s < 2; s++){
		this.newColony(s);
		if(s === BLACK && options.landing) this.land(s, y * W + x[s] + 4);
		else if(ants[s]) this.makeColony(s, x[s], y, ants[s]);
	}
	this.openPockets((y - 2) * W + x[0]);
	this.updateFields();
	while(this.surface_food < 80)
		this.growFood();
	this.indexAnts();
	this.startNature(options.landing);
	if(this.fields_stale)
		this.updateFields();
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

//for terrain on the surface
function isRock(terrain){ return terrain >= FIRST_ROCK && terrain <= BOULDER; }

//tiles apart, or a large number when one is underground and the other is not
function apart(a, b){
	if(under(a) !== under(b))
		return 999;
	return Math.max(Math.abs(xOf(a) - xOf(b)), Math.abs(yOf(a) - yOf(b)));
}

Sim.prototype.passable = function(i){
	//a rock on an entrance only slows ants down, see walkTo
	return under(i) ? this.terrain[i] === TUNNEL : !isRock(this.terrain[i]) || this.link[i] >= 0;
};

//an entrance with a rock on it
Sim.prototype.blocked = function(i){
	return i < LAYER && isRock(this.terrain[i]) && this.link[i] >= 0;
};

//Ants at work on a rock that closes an entrance. The more of them, the faster.
Sim.prototype.clearGate = function(top, work){
	for(var i = 0; i < this.entrances.length; i++){
		var e = this.entrances[i];
		if(e.top !== top) continue;
		e.work = (e.work || 0) + work;
		if(e.work < GATE_WORK) return;
		e.work = 0;
		this.bare(top);
		this.version.map++;
		this.say(e.side, 'Your ants cleared the rock from the entrance.');
		return;
	}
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
	//no squeezing diagonally between two rocks. Tunnels do go diagonally: see
	//Soil.js for how that looks
	if(d > 3 && !under(i) && !this.passable(yOf(i) * W + x) && !this.passable(y * W + xOf(i)))
		return -1;
	return n;
};

/*
 * Setting up
 */

Sim.prototype.makeSurface = function(){
	var waves = [], sim = this, i;
	for(i = 0; i < 5; i++) waves.push([(this.random() - 0.5) * 0.9, (this.random() - 0.5) * 0.9, this.random() * 7]);
	//green and bare ground in large patches
	function green(i){
		return waves.reduce(function(sum, wave){ return sum + Math.sin(xOf(i) * wave[0] + yOf(i) * wave[1] + wave[2]); }, 0) > 0.2;
	}
	//what is larger than a tile needs some room
	function crowded(i){
		for(var dy = -2; dy <= 0; dy++)
			for(var dx = -2; dx <= 2; dx++)
				if(inside(xOf(i) + dx, yOf(i) + dy) && [TUFT, FERN, TWIG, BARE].indexOf(sim.terrain[i + dy * W + dx]) >= 0) return true;
		return false;
	}
	if(!this.house) this.layBoulders();
	for(i = 0; i < LAYER; i++){
		if(this.terrain[i] === BOULDER) continue;
		var lush = green(i), luck = this.random();
		this.terrain[i] = lush ? [0, 0, 0, 2][this.pick(4)] : [3, 5, 3, 5, 1, 4][this.pick(6)];
		if(this.house){
			if(luck < 0.06) this.terrain[i] = GROUNDS + this.pick(PLANTS + ROCKS);
		} else if(luck < 0.075){
			//ants can walk all around a boulder
			var beside = false;
			this.neighborTiles(i, function(tile){ if(sim.terrain[tile] === BOULDER) beside = true; });
			if(!beside) this.terrain[i] = FIRST_ROCK + this.pick(ROCKS);
		} else if(luck < (lush ? 0.21 : 0.17)){
			var kinds = lush ? GREEN : BROWN, kind = kinds[this.pick(kinds.length)];
			if(kind < TUFT || kind === LEAVES || kind === PEBBLES || !crowded(i)) this.terrain[i] = kind;
		}
	}
};

//The same boulders in both halves, turned around, so that nobody is lucky.
Sim.prototype.layBoulders = function(){
	var sim = this;
	function fits(tile){
		var x = xOf(tile), y = yOf(tile);
		if(x < 1 || x > W / 2 - 2 || y < 1 || y > H - 2) return false;
		//not where the nests will be, see the constructor
		if(x > 6 && x < 22 && Math.abs(y - H / 2) < 6) return false;
		for(var dy = -2; dy <= 2; dy++)
			for(var dx = -2; dx <= 2; dx++)
				if(inside(x + dx, y + dy) && sim.terrain[tile + dy * W + dx] === BOULDER) return false;
		return true;
	}
	for(var tries = 0, laid = 0; tries < 80 && laid < 5; tries++){
		var tiles = this.boulderAt(1 + this.pick(W / 2 - 3), 1 + this.pick(H - 3));
		if(!tiles.every(fits)) continue;
		tiles.forEach(function(tile){
			sim.terrain[tile] = sim.terrain[tile + W - 1 - 2 * xOf(tile)] = BOULDER;
		});
		laid++;
	}
};

//the tiles of a new boulder with its corner at x, y
Sim.prototype.boulderAt = function(x, y){
	var rows = BOULDERS[this.pick(BOULDERS.length)], flip = this.random() < 0.5, tiles = [];
	rows.forEach(function(row, dy){
		for(var dx = 0; dx < row.length; dx++)
			if(row[flip ? row.length - 1 - dx : dx] === '#') tiles.push((y + dy) * W + x + dx);
	});
	return tiles;
};

//Leaves nothing but ground on a surface tile. A boulder goes as a whole.
Sim.prototype.bare = function(i){
	var tiles = [i], terrain = this.terrain, sim = this;
	function more(tile){ if(terrain[tile] === BOULDER && tiles.indexOf(tile) < 0) tiles.push(tile); }
	if(terrain[i] === BOULDER)
		for(var k = 0; k < tiles.length; k++) this.neighborTiles(tiles[k], more);
	tiles.forEach(function(tile){
		//the same kind as around it
		var kind = -1, count = 0;
		sim.neighborTiles(tile, function(n){
			if(terrain[n] < GROUNDS && sim.pick(++count) === 0) kind = terrain[n];
		});
		terrain[tile] = kind < 0 ? sim.pick(GROUNDS) : kind === 4 ? 3 : kind === 2 ? 0 : kind;
	});
};

//Makes sure that every open tile can be reached: a ring of rocks is a trap, and
//food inside of one drives the ants around it mad.
Sim.prototype.openPockets = function(from){
	var reach = new Int16Array(CELLS), i, d, n, opened;
	do {
		this.fill(reach, [from]);
		opened = false;
		//the first tile of a pocket may have no rock next to it, in a corner of the map
		for(i = 0; i < LAYER && !opened; i++){
			if(reach[i] >= 0 || !this.passable(i)) continue;
			for(d = 0; d < 4; d++){
				n = (yOf(i) + DY[d]) * W + xOf(i) + DX[d];
				if(inside(xOf(i) + DX[d], yOf(i) + DY[d]) && n < LAYER && !this.passable(n)){
					this.bare(n);
					opened = true;
				}
			}
		}
	} while(opened);
};

Sim.prototype.newColony = function(side){
	this.colonies[side] = {
		side: side,
		health: 100,
		hunger: 0,
		brood: [],				//{tile, age, kind}
		behavior: {forage: 60, dig: 15, nurse: 25},
		caste: {worker: 80, soldier: 20, breeder: 0},	//what the eggs become
		auto_jobs: true,		//the ants see for themselves what is needed
		auto_caste: true,
		home: new Int16Array(CELLS).fill(-1),	//steps to the queen
		exit: new Int16Array(CELLS).fill(-1),	//steps to the surface
		nursery: new Int16Array(CELLS).fill(-1),	//steps to the nursery
		store: new Int16Array(CELLS).fill(-1),	//steps to a free place for food
		shelf: new Uint8Array(CELLS),	//where food belongs
		rally: new Int16Array(CELLS),	//steps to where the captain calls
		trail: new Float32Array(LAYER),	//scent left by ants bringing food home
		alarm: new Float32Array(LAYER),	//scent that makes ants stay and fight
		captain: -1,			//the ant that leads a colony without players
		call: null,				//{tile, war, until}
		ways: [],				//the same for each room
		stored: 0,
		tunnels: 0,
		faces: [],				//where the nest is being dug, see digSpot
		rooms: [],				//{kind, at, tiles, done}, see Nest.js
		royal: -1,				//where the queen wants to be
		looked: 0,				//for a place for a new room
		restock: true,			//food was put down or taken: update the way to the store
		egg: 40,
		raided: 0,
		starved: 0,
		threat: 0,				//ants lately killed by the others, see planCaste
		stats: {eaten: 0, killed: 0, expired: 0, won: 0, laid: 0, hatched: 0, gathered: 0, health: 0, seconds: 0},
		queen: null				//none: the colony is dead, or was never there
	};
};

Sim.prototype.makeColony = function(side, x, y, ants){
	this.clearGround(x, y);
	var colony = this.colonies[side], middle = this.digNest(side, y * W + x), i;
	colony.queen = this.addAnt(side, QUEEN, middle);
	for(i = 0; i < ants; i++)
		this.addAnt(side, i % 5 === 4 ? SOLDIER : WORKER, middle + this.pick(5) - 2);
	//some young of every age
	for(i = 0; i < 6 && ants; i++)
		colony.brood.push({tile: middle + this.pick(3) - 1, age: Math.floor(GROW_TICKS * i / 6), kind: i % 5 === 4 ? SOLDIER : WORKER});
	//a colony that has been here for a while
	this.updateFields();
	for(i = ants > 10 ? ants * 5 : 0; i > 0 && (colony.tunnels < 12 + ants * 1.2 || colony.rooms.some(function(room){ return !room.done; })); i--){
		var dirt = this.digSpot(colony);
		if(dirt < 0) continue;
		this.carve(dirt);
		colony.home[dirt] = 1;	//the next tunnel may start from here
	}
	var sim = this;
	colony.rooms.forEach(function(room){
		if(!room.done) return;
		if(room.kind === 'queen') colony.queen.at = colony.royal = room.at;
	});
	this.updateFields();
	var shelves = this.shelves(colony, true);
	for(i = ants; i > 10; i--){
		if(shelves.length){
			//on heaps, as the ants do it
			this.putFood(shelves[0]);
			if(this.food[shelves[0]] >= FULL) shelves.shift();
			continue;
		}
		var n = middle;
		for(var steps = 0; steps < 14; steps++) n = Math.max(n, this.step(n, this.pick(8)));
		if(this.link[n] < 0) this.putFood(n);
	}
};

Sim.prototype.clearGround = function(x, y){
	for(var dy = -3; dy <= 3; dy++)
		for(var dx = -3; dx <= 3; dx++)
			this.bare((y + dy) * W + x + dx);
};

//A shaft down to a chamber with some food. Returns the middle of the chamber.
Sim.prototype.digNest = function(side, top){
	var x = this.columnFor(side, xOf(top)), row = H, chamber = H + 9, left = side * W / 2 + 5, right = left + W / 2 - 11;
	var slant = this.random() < 0.5 ? 1 : -1, run = 2 + this.pick(3), dx, sim = this;
	//straight down through the grass, then this way and that way
	for(; row < chamber; row++){
		this.carve(row * W + x);
		if(row === H) continue;
		if(!run-- || x + slant < left || x + slant > right){
			slant = -slant;
			run = 1 + this.pick(3);
		}
		if(x + slant >= left && x + slant <= right) x += slant;
	}
	//the chamber: three rows, slanted as well
	var middle = chamber * W + x, store = [];
	this.carve(middle);
	for(dx = -2; dx <= 2; dx++){
		if(dx > -2) store.push(middle + W + dx * slant);
		if(dx < 2) store.push(middle - W + dx * slant);
	}
	store.push(middle - 2, middle + 2);
	var tiles = store.concat(middle - 1, middle + 1);
	tiles.forEach(function(tile){ sim.carve(tile); });
	this.colonies[side].rooms.push({kind: 'first', at: middle, tiles: tiles.concat(middle), done: true});
	this.addEntrance(side, top);
	store.forEach(function(tile, i){ sim.putFood(store[i >> 2]); });
	return middle;
};

//A full game begins with a young queen who has just landed.
Sim.prototype.land = function(side, tile){
	this.clearGround(xOf(tile), yOf(tile));
	this.colonies[side].queen = this.addAnt(side, QUEEN, tile);
	this.landing = side;
};

//She digs a nest where she is and starts laying eggs. Then she is no longer the
//yellow ant: that will be the first ant to hatch.
Sim.prototype.foundNest = function(player){
	var queen = player.ant, here = queen.at, x = xOf(here), y = yOf(here), side = player.side;
	if(x % (W / 2) < 6 || x % (W / 2) > W / 2 - 7 || nestOf(LAYER + here) !== side || y < 1 || y > H - 2 ||
			this.link[here] >= 0 || this.pitAt(here) || this.entrances.some(function(e){ return apart(e.top, here) <= 2; }))
		return this.tell(player.id, 'This is no good place for a nest. Try closer to the middle of the ' + (side ? 'right' : 'left') + ' half.');
	this.clearFood(here);
	queen.at = this.digNest(side, here);
	queen.next = -1;
	queen.path = null;
	queen.player = null;
	queen.hp = HP[QUEEN];
	player.ant = null;
	player.respawn = 6 * TPS;
	this.landing = -1;
	for(var i = 0; i < 2; i++)
		this.addAnt(side, WORKER, queen.at);
	this.updateFields();
	this.indexAnts();
	this.tell(player.id, 'You start the brood. Your wings fall off, and the first eggs are laid. The first ant to hatch will be you.');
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
	this.bare(top);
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
		called: false,	//by the captain
		alarmed: false,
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
		alarm: false,		//leaves alarm scent wherever it goes
		mark: MARK,
		look: null,			//an ant to tell about
		messages: []
	};
	this.players[id] = player;
	if(this.landing === side && this.colonies[side].queen.player === null){
		this.inhabit(player, this.colonies[side].queen);
		this.tell(id, 'You are a young queen. Walk to a good place, then press Dig hole to start your nest there.');
	} else {
		this.hatch(player);
	}
	return player;
};

//The player's ant stays, as one of the others.
Sim.prototype.removePlayer = function(id){
	if(!Object.prototype.hasOwnProperty.call(this.players, id))
		return;
	var player = this.players[id], ant = player.ant;
	this.release(player);
	if(ant){
		if(ant.kind === QUEEN) this.leaveQueen(ant);
		ant.player = null;
		ant.hp = Math.min(ant.hp, HP[ant.kind]);
		ant.path = null;
		ant.target = -1;
		this.drop(ant);
	}
	delete this.players[id];
};

//makes an ant the yellow ant of a player
Sim.prototype.inhabit = function(player, ant){
	ant.player = player.id;
	ant.hp += PLAYER_BONUS_HP;
	ant.energy = 100;
	ant.act = -1;		//tile where a double click asked for something
	ant.task = null;	//{what, tile or id}: anything else it is on its way to do
	ant.holds = null;	//'rock', or an egg. Food is in ant.food
	ant.prey = null;
	player.ant = ant;
	player.follow_from = -1;
};

//What a yellow ant holds, other than food, falls down.
Sim.prototype.drop = function(ant){
	if(ant.holds && ant.holds !== 'rock' && under(ant.at)){
		ant.holds.tile = ant.at;
		ant.holds.by = null;
		this.colonies[ant.side].brood.push(ant.holds);
	}
	ant.holds = null;
};

//gives a player a new yellow ant, next to the queen
Sim.prototype.hatch = function(player){
	if(!this.colonies[player.side].queen)
		return;
	//next to the queen, not hidden behind her
	var home = this.colonies[player.side].home, tile = this.colonies[player.side].queen.at;
	for(var i = LAYER, count = 0; i < CELLS; i++)
		if(home[i] === 2 && this.link[i] < 0 && this.pick(++count) === 0)
			tile = i;
	this.inhabit(player, this.addAnt(player.side, WORKER, tile));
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

Sim.prototype.sayAll = function(text){
	this.say(BLACK, text);
	this.say(RED, text);
};

/*
 * Food
 */

//One piece more on a tile. Returns whether there was room for it.
Sim.prototype.putFood = function(i){
	if(this.food[i] >= FULL || !this.passable(i))
		return false;
	this.food[i]++;
	if(under(i)){
		this.colonies[nestOf(i)].stored++;
		this.colonies[nestOf(i)].restock = true;
	} else {
		this.surface_food++;
	}
	this.version.food++;
	return true;
};

Sim.prototype.takeFood = function(i){
	if(!this.food[i])
		return false;
	this.food[i]--;
	if(under(i)){
		this.colonies[nestOf(i)].stored--;
		this.colonies[nestOf(i)].restock = true;
	} else {
		this.surface_food--;
	}
	this.version.food++;
	return true;
};

Sim.prototype.clearFood = function(i){
	while(this.takeFood(i));
};

//Food comes in piles, one on each side of the map so that nobody is lucky.
Sim.prototype.growFood = function(){
	var x = 4 + this.pick(W / 2 - 6), y = 4 + this.pick(H - 8);
	for(var n = 0; n < 22; n++){
		var fx = this.normal(x, 1.3), fy = this.normal(y, 1.3);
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
		this.fill(colony.home, colony.queen && under(colony.queen.at) ? [colony.queen.at] : []);
		this.fill(colony.exit, this.entrances.filter(function(e){
			return e.side === s;
		}).map(function(e){ return e.top; }));
		this.updateRooms(colony);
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
	if(this.blocked(n))
		return this.clearGate(n, 1);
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

//The first step of the shortest way to a tile for which goal(tile) is true, or
//-1 when there is none within so many steps. The way leads around obstacles, and
//equally close goals and left and right are equally likely.
Sim.prototype.seek = function(from, radius, goal){
	var seen = this.seen, came = this.near, queue = this.queue, stamp = ++this.stamp;
	var head = 0, tail = 0, found = -1, count = 0, flip = this.pick(8);
	queue[tail++] = from;
	seen[from] = stamp;
	for(var depth = 0; depth < radius && found < 0 && head < tail; depth++){
		for(var end = tail; head < end; head++){
			var i = queue[head];
			for(var d = 0; d < 8; d++){
				var n = this.step(i, d ^ flip);
				if(n < 0 || seen[n] === stamp) continue;
				seen[n] = stamp;
				came[n] = i;
				queue[tail++] = n;
				if(goal(n) && this.pick(++count) === 0) found = n;
			}
		}
	}
	while(found >= 0 && came[found] !== from)
		found = came[found];
	return found;
};

//Mostly straight on, sometimes turning. keep(tile) can rule tiles out.
Sim.prototype.wander = function(ant, keep, turn){
	if(this.random() < (turn || 0.25))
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
		else if(ant.kind === QUEEN)
			this.runQueen(ant);
		else
			this.runAnt(ant);
	}
	this.runNature();
	this.runCorpses();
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
	var dead = false;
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
		var prey = foe ? null : this.preyFor(ant);
		foe = foe || prey;
		ant.fighting = !!foe;
		//an ant killed in this round still gets its blow in: nobody goes first
		if(!foe || (this.now + ant.id) % 10)
			continue;
		var damage = DAMAGE[ant.kind] + (ant.player !== null ? PLAYER_BONUS_DAMAGE : 0);
		damage *= 0.5 + this.colonies[ant.side].health / 200;	//hungry ants fight badly
		//Luck, as in SimAnt: a worker beats a soldier one time out of five. The
		//average stays what it was. Not for bugs, queens and yellow ants
		if(!prey && foe.kind !== QUEEN && foe.player === null)
			damage *= this.random() < GRIP ? GRIP_DAMAGE : (1 - GRIP * GRIP_DAMAGE) / (1 - GRIP);
		var before = foe.hp;
		foe.hp -= damage * (0.5 + this.random());
		if(prey) prey.hurt = this.now;
		if(foe.hp <= 0){
			dead = true;
			if(before > 0 && !prey){
				foe.by = 'killed';
				this.colonies[ant.side].stats.won++;
				this.colonies[foe.side].threat++;
			}
		}
	}
	if(dead)
		this.bury();
};

Sim.prototype.bury = function(){
	var sim = this;
	this.buryBugs();
	this.ants = this.ants.filter(function(ant){
		if(ant.hp > 0)
			return true;
		sim.colonies[ant.side].stats[ant.by || 'killed']++;
		if(under(ant.at) && sim.corpses.length < 30)
			sim.corpses.push({tile: ant.at, side: ant.side, kind: ant.kind, by: null, age: 0});
		if(ant.food && sim.link[ant.at] < 0)
			sim.putFood(ant.at);
		if(ant.player !== null)
			sim.drop(ant);
		sim.putEgg(ant);
		sim.putCorpse(ant);
		if(ant.kind === QUEEN){
			sim.queenDies(ant);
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

//The end of a normal game. In a full game the patch belongs to the others now,
//and only the end of the black colony ends the game on this patch.
Sim.prototype.queenDies = function(queen){
	var side = queen.side, colony = this.colonies[side], player = this.players[queen.player];
	if(!this.campaign || side === BLACK){
		this.over = true;
		this.winner = 1 - side;
		return;
	}
	if(player) player.ant = null;
	colony.queen = null;
	colony.brood = [];
	colony.call = null;
	this.landing = -1;
	this.fields_stale = true;
	this.ants.forEach(function(ant){
		if(ant.side !== side) ant.raiding = false;
	});
	this.say(1 - side, 'The ' + (side ? 'red' : 'black') + ' queen is dead. This patch is yours!');
};

/*
 * What the ants do by themselves
 */

Sim.prototype.runAnt = function(ant){
	if(!this.walk(ant, SPEED.ant) || ant.fighting)
		return;
	var colony = this.colonies[ant.side];
	if(ant.egg){
		ant.egg.tile = ant.at;
		if(ant.job !== 'nurse' || ant.leader !== null || ant.raiding || ant.called || !under(ant.at)) this.putEgg(ant);
	}

	if(ant.corpse)
		return this.runUndertaker(ant, colony);

	//in its own nest, an ant recovers
	if(under(ant.at) && ant.hp < HP[ant.kind] && colony.health > 30 && !this.wet(ant.at))
		ant.hp = Math.min(HP[ant.kind], ant.hp + 0.5);

	//get away from water in the nest
	if(this.water && under(ant.at) && this.wet(ant.at, 2) && this.random() < 0.9 && this.descend(ant, colony.exit))
		return;
	ant.alarmed = false;
	if(ant.raiding)
		return this.runRaider(ant);
	//those who are called while they bring food put it away first
	if(ant.leader !== null && ant.food && under(ant.at) && nestOf(ant.at) === ant.side && colony.home[ant.at] >= 0)
		return this.runCarrier(ant, colony);
	if(ant.leader !== null)
		return this.runRecruit(ant);
	if(ant.called)
		return this.runCalled(ant, colony);
	if(ant.feeds && this.runFeeder(ant))
		return;
	//strayed into the other nest, or anywhere it can not get home from
	if(colony.home[ant.at] < 0){
		this.wander(ant);
		return;
	}
	if(ant.food)
		return this.runCarrier(ant, colony);
	if(ant.id === colony.captain)
		return this.runCaptain(ant, colony);
	if(this.runAlarmed(ant, colony))
		return;
	if(ant.kind === BREEDER)
		return this.runIdle(ant, colony);	//only stands around the queen
	if(ant.kind === SOLDIER)
		return this.runSoldier(ant, colony);
	if(ant.job === 'dig')
		return this.runDigger(ant, colony);
	if(ant.job === 'nurse')
		return this.runNurse(ant, colony);
	this.runForager(ant, colony);
};

//Also for soldiers that go along, and leave the food to the others
Sim.prototype.runForager = function(ant, colony, patrol){
	var here = ant.at, sim = this;
	if(under(here)){
		if(!this.descend(ant, colony.exit))
			this.wander(ant);
		return;
	}
	if(this.food[here] && !patrol){
		this.takeFood(here);
		ant.food = true;
		return;
	}
	var d, n = patrol ? -1 : this.towardsFood(here);
	if(n >= 0){
		this.walkTo(ant, n);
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
		//The trail ends here, and there is no food. Rub it out, or everybody
		//would crowd around an empty place until the scent is gone, and move on.
		if(colony.trail[here] >= 6 && !patrol){
			this.neighborTiles(here, function(tile){ colony.trail[tile] *= 0.6; });
			ant.heading = ant.dir;
		}
	}
	this.wander(ant, function(tile){ return sim.link[tile] < 0; }, 0.1);
};

//calls each(tile) for a surface tile and those around it
Sim.prototype.neighborTiles = function(tile, each){
	for(var dy = -1; dy <= 1; dy++)
		for(var dx = -1; dx <= 1; dx++)
			if(inside(xOf(tile) + dx, yOf(tile) + dy) && tile + dy * W + dx < LAYER)
				each(tile + dy * W + dx);
};

//The next step to food nearby or to a caterpillar, or -1. Only if there is a way:
//food behind rocks is seen but not reached.
Sim.prototype.towardsFood = function(from){
	var food = this.food, n;
	if(this.piecesNear(from, 4)){
		n = this.seek(from, 7, function(tile){ return food[tile] > 0; });
		if(n >= 0)
			return n;
	}
	for(var i = 0; i < this.bugs.length; i++){
		var bug = this.bugs[i];
		if(bug.kind === Sim.CATERPILLAR && apart(bug.at, from) <= 5 && apart(bug.at, from) > 1)
			return this.seek(from, 8, function(tile){ return apart(tile, bug.at) <= 1; });
	}
	return -1;
};

//how much food lies around a surface tile
Sim.prototype.piecesNear = function(from, radius){
	var n = 0, x0 = Math.max(0, xOf(from) - radius), x1 = Math.min(W - 1, xOf(from) + radius);
	var y0 = Math.max(0, yOf(from) - radius), y1 = Math.min(H - 1, yOf(from) + radius);
	for(var y = y0; y <= y1; y++)
		for(var x = x0; x <= x1; x++)
			n += this.food[y * W + x];
	return n;
};

//Ants that smell alarm scent stay there, ready to fight. The stronger it is,
//the more of them.
Sim.prototype.runAlarmed = function(ant, colony){
	if(under(ant.at) || colony.alarm[ant.at] < 8 || this.random() > 0.35 + colony.alarm[ant.at] / 200)
		return false;
	ant.alarmed = true;
	if(!this.charge(ant, 5) && this.random() < 0.4)
		this.wander(ant, function(tile){ return colony.alarm[tile] >= 8; });
	return true;
};

//One step towards an enemy close by. Returns false when there is none. Only those
//who would bite a spider or an ant lion go there, or they would stand around it
//and wait to be eaten.
Sim.prototype.charge = function(ant, radius){
	var from = ant.at, best = -1, closest = radius + 1, count = 0, brave = this.brave(ant);
	function look(at){
		var distance = apart(from, at);
		if(distance < closest){
			closest = distance;
			count = 0;
		}
		return distance === closest && distance <= radius && ++count;
	}
	var i, n;
	for(i = 0; i < this.ants.length; i++)
		if(this.ants[i].side !== ant.side && (n = look(this.ants[i].at)) && this.pick(n) === 0)
			best = this.ants[i].at;
	if(brave && this.spider && (n = look(this.spider.at)) && this.pick(n) === 0)
		best = this.spider.at;
	for(i = 0; i < this.bugs.length; i++)
		if((this.bugs[i].kind === Sim.CATERPILLAR || brave && this.bugs[i].kind === Sim.ANT_LION) && (n = look(this.bugs[i].at)) && this.pick(n) === 0)
			best = this.bugs[i].at;
	if(best < 0)
		return false;
	n = this.seek(from, radius + 2, function(tile){ return apart(tile, best) <= 1; });
	if(n < 0)
		return false;
	this.walkTo(ant, n);
	return true;
};

/*
 * The captain of a colony without players, such as the Red Captain. It walks
 * around outside, calls others to a pile of food, and calls soldiers together
 * when enemies come near.
 */

Sim.prototype.runCaptain = function(ant, colony){
	if(under(ant.at)){
		if(!this.descend(ant, colony.exit))
			this.wander(ant);
		return;
	}
	var enemies = 0;
	for(var i = 0; i < this.ants.length; i++)
		if(this.ants[i].side !== ant.side && apart(this.ants[i].at, ant.at) <= 8) enemies++;
	if(enemies >= 3)
		this.callAnts(colony, ant.at, true);
	else if(!colony.call && this.piecesNear(ant.at, 4) >= 5)
		this.callAnts(colony, ant.at, false);
	if(colony.call && colony.call.war && this.charge(ant, 6))
		return;
	//not too far from home
	if(colony.home[ant.at] > 45 && this.random() < 0.5)
		this.descend(ant, colony.home);
	else
		this.wander(ant, null, 0.1);
};

Sim.prototype.callAnts = function(colony, tile, war){
	var call = colony.call;
	if(call && call.war >= war && this.now < call.since + 2 * TPS)
		return;
	colony.call = {tile: tile, war: war, since: this.now, until: this.now + CALL_TICKS};
	this.fill(colony.rally, [tile]);
	var side = colony.side, captain = colony.captain, called = 0;
	this.ants.forEach(function(ant){ if(ant.side === side && ant.called) called++; });
	this.ants.filter(function(ant){
		return ant.side === side && ant.player === null && ant.leader === null && !ant.raiding && !ant.called && !ant.food &&
			ant.id !== captain && ant.kind === (war ? SOLDIER : WORKER) && (war || ant.job === 'forage') && colony.rally[ant.at] >= 0;
	}).sort(function(a, b){
		return colony.rally[a.at] - colony.rally[b.at];
	}).slice(0, Math.max(0, (war ? 10 : 6) - called)).forEach(function(ant){
		ant.called = true;
	});
};

Sim.prototype.runCalled = function(ant, colony){
	var call = colony.call;
	if(!call || this.now > call.until || (colony.rally[ant.at] <= 2 && !call.war)){
		ant.called = false;		//there. A worker will see the food by itself
		return;
	}
	if(call.war && this.charge(ant, 5))
		return;
	if(colony.rally[ant.at] <= 2 || !this.descend(ant, colony.rally))
		this.wander(ant);
};

//Soldiers do much the same as workers, but no nursing. See postSoldiers
Sim.prototype.runSoldier = function(ant, colony){
	if(ant.patrol && !colony.shelter){
		//when the nest is short of food, they carry some too
		if(under(ant.at) || !this.charge(ant, 4))
			this.runForager(ant, colony, colony.stored >= 6);
		return;
	}
	if(ant.guard || ant.patrol){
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

Sim.prototype.runRecruit = function(ant){
	var player = this.players[ant.leader], leader = player && player.ant;
	if(!leader)
		return;
	//they attack whatever comes near, but do not run far
	if(apart(ant.at, leader.at) <= 4 && this.charge(ant, 3))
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
	if(!target.queen)
		ant.raiding = false;
	else if(target.home[ant.at] < 0)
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

	if(ant.energy <= 0 && this.now % TPS === 0){
		ant.hp -= 1;
		if(ant.hp <= 0){
			ant.by = 'expired';
			return this.bury();
		}
	}
	//it does not starve with food between its jaws
	if(ant.food && ant.energy < STARVING)
		this.eat(ant, 'You were very hungry, and ate the food you carried.');
	//a hungry ant is fed by the others
	if(ant.energy < this.players[ant.player].mark && this.now % TPS === 0 && !this.beFed(ant, 'You were hungry. Another ant fed you.'))
		this.callFeeder(ant);

	if(ant.kind === QUEEN && ant.next < 0 && ant.at !== ant.was){
		ant.was = ant.at;
		this.fields_stale = true;		//the way to the queen is a new one
	}
	if(!this.walk(ant, ant.kind === QUEEN && under(ant.at) ? SPEED.queen : SPEED.player))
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
		if(this.blocked(n))
			return this.clearGate(n, 8);
		ant.path.shift();
		this.walkTo(ant, n);
		ant.energy = Math.max(0, ant.energy - 0.12);
		//carrying food home leaves a trail, just like the others do
		if(ant.food && !under(ant.at))
			colony.trail[ant.at] = Math.min(255, colony.trail[ant.at] + 90);
		if(this.players[ant.player].alarm && !under(ant.at))
			this.dropAlarm(colony, ant.at);
		return;
	}
	ant.path = null;
	if(ant.hole){
		ant.hole = false;
		if(this.landing === ant.side && ant.kind === QUEEN)
			return this.foundNest(this.players[ant.player]);
		if(under(ant.at))
			this.tell(ant.player, 'Double-click the grass at the top of your nest to dig a way out.');
		else
			this.digEntrance(ant);
	}
	if(ant.breakout >= 0){
		if(ant.at === ant.breakout + W && ++ant.work < PLAYER_DIG_TICKS)
			return;
		var hole = ant.breakout;
		ant.breakout = -1;
		ant.work = 0;
		if(ant.at === hole + W && this.breakThrough(ant, hole)){
			//and straight out
			ant.path = [hole];
			ant.digs = false;
			ant.act = hole;
			return;
		}
	}
	if(ant.act >= 0){
		if(ant.act === ant.at)
			this.act(ant);
		ant.act = -1;
	}
	if(ant.task)
		this.runTask(ant);
};

Sim.prototype.dropAlarm = function(colony, tile){
	colony.alarm[tile] = Math.min(255, colony.alarm[tile] + 70);
};

//Eats the food it carries, or that lies under it.
Sim.prototype.eat = function(ant, text){
	if(ant.food) ant.food = false;
	else if(!this.takeFood(ant.at)) return false;
	ant.energy = Math.min(100, ant.energy + MEAL);
	this.tell(ant.player, text || 'You ate the food.');
	return true;
};

//Ants share food, even after they have eaten it. It comes out of the store.
Sim.prototype.beFed = function(ant, text){
	var colony = this.colonies[ant.side], other = null;
	this.neighbors(ant.at, function(near){
		if(near.side !== ant.side || near.player !== null || near.kind === QUEEN) return false;
		other = near;
		return true;
	});
	if(!other)
		return false;
	if(!this.eatStored(ant.side)){
		if(colony.health < 30) return false;
		colony.health -= 2;
	}
	ant.energy = Math.min(100, ant.energy + MEAL);
	this.tell(ant.player, text);
	return true;
};

//No ant next to the hungry yellow one: the closest that is free comes to it.
Sim.prototype.callFeeder = function(hungry){
	var side = hungry.side, best = null, least = 15;
	if(!this.colonies[side].stored && this.colonies[side].health < 30) return;		//nobody has anything
	for(var i = 0; i < this.ants.length; i++){
		var ant = this.ants[i], far = apart(ant.at, hungry.at);
		if(ant.side !== side) continue;
		if(ant.feeds === hungry.player) return;		//on its way
		if(ant.player !== null || ant.kind > SOLDIER || ant.leader !== null || ant.raiding || ant.called || ant.fighting || ant.food || ant.egg || ant.corpse) continue;
		if(far < least){
			least = far;
			best = ant;
		}
	}
	if(!best) return;
	best.feeds = hungry.player;
	best.feeds_until = this.now + 20 * TPS;
	best.path = null;
	best.target = -1;
};

//Returns false when there is nobody to feed any more.
Sim.prototype.runFeeder = function(ant){
	var player = this.players[ant.feeds], hungry = player && player.ant, path = null;
	if(hungry && hungry.energy < player.mark && this.now < ant.feeds_until){
		if(apart(ant.at, hungry.at) <= 1) return true;		//see runPlayer
		path = this.findPath(ant.at, hungry.at);
	}
	if(!path || !path.length || !this.passable(path[0])){
		ant.feeds = null;
		return false;
	}
	this.walkTo(ant, path[0]);
	return true;
};

//The Eat button, and a double click on the yellow ant itself
Sim.prototype.eatSomething = function(ant){
	if(ant.energy >= 97)
		this.tell(ant.player, ant.food ? 'You are not hungry. Take the food to your nest.' : 'You are not hungry.');
	else if(!this.eat(ant) && !this.beFed(ant, 'Another ant fed you.'))
		this.tell(ant.player, 'There is nothing to eat here. Find food, or recruit an ant: it will feed you.');
};

//Going to another ant, or carrying rocks and brood around
Sim.prototype.runTask = function(ant){
	var task = ant.task, sim = this, colony = this.colonies[ant.side], i;
	if(task.what === 'ant'){
		var other = null;
		for(i = 0; i < this.ants.length; i++)
			if(this.ants[i].id === task.id) other = this.ants[i];
		if(!other || --task.tries < 0){
			ant.task = null;
		} else if(apart(ant.at, other.at) > 1){
			ant.path = this.findPath(ant.at, other.at);		//it may have moved on
			if(ant.path) ant.path = ant.path.slice(0, 3);
			else ant.task = null;
		} else if(other.side === ant.side){
			ant.task = null;
			this.eatSomething(ant);
		}
		return;		//next to an enemy, it fights by itself
	}
	ant.task = null;
	var tile = task.tile;
	if(task.what === 'brood'){
		for(i = 0; i < colony.brood.length && ant.at === tile; i++)
			if(colony.brood[i].tile === tile){
				ant.holds = colony.brood.splice(i, 1)[0];
				return this.tell(ant.player, 'You picked up the young. Double-click in your nest to put it down.');
			}
	} else if(task.what === 'lift' && apart(ant.at, tile) <= 1 && LIFT[this.terrain[tile]] !== undefined){
		var left = LIFT[this.terrain[tile]];
		if(left < 0) this.bare(tile);
		else this.terrain[tile] = left;
		ant.holds = 'rock';
		this.fields_stale = true;
		this.version.map++;
		this.tell(ant.player, 'You picked up a rock. Press Put down, or double-click where you want it, even on an entrance.');
	} else if(task.what === 'drop' && apart(ant.at, tile) <= 1){
		tile = this.rockPlace(ant, tile);
		if(tile < 0){
			this.tell(ant.player, 'There is no room for a rock here.');
			return;
		}
		this.terrain[tile] = PEBBLE;
		ant.holds = null;
		this.fields_stale = true;
		this.version.map++;
		this.entrances.forEach(function(e){
			if(e.top !== tile) return;
			e.work = 0;
			sim.say(e.side, e.side === ant.side ? 'You closed your own entrance.' : 'Somebody put a rock on your entrance!');
			if(e.side !== ant.side) sim.say(ant.side, 'You closed the entrance. It will take them a while to clear it.');
		});
		//it was put down right here: step off it
		if(tile === ant.at && this.link[tile] < 0) this.walkTo(ant, this.stepAside(ant.at));
	}
};

//A tile next to this one that an ant can go to, or -1
Sim.prototype.stepAside = function(tile){
	for(var d = 0; d < 8; d++){
		var n = this.step(tile, d);
		if(n >= 0 && !this.pitAt(n)) return n;
	}
	return -1;
};

//Where an ant can put its rock: on the tile it was told, next to it or right
//where it stands, or else on the closest one around it. -1: nowhere
Sim.prototype.rockPlace = function(ant, tile){
	var sim = this, best = -1, least = Infinity;
	function free(n){
		if(sim.food[n] || isRock(sim.terrain[n]) || sim.pitAt(n)) return false;
		if(sim.link[n] >= 0) return n === tile;		//ants can still get through there
		return (n !== ant.at || sim.stepAside(n) >= 0) && !sim.ants.some(function(a){ return a !== ant && (a.at === n || a.next === n); });
	}
	if(free(tile)) return tile;
	for(var d = 0; d < 8; d++){
		var n = this.step(ant.at, d), far = n < 0 ? 0 : Math.hypot(xOf(n) - xOf(tile), yOf(n) - yOf(tile));
		if(n >= 0 && far < least && free(n)){
			best = n;
			least = far;
		}
	}
	return best;
};

//What a double click means depends on where it was.
Sim.prototype.act = function(ant){
	var here = ant.at;
	if(this.link[here] >= 0){
		if(ant.kind === QUEEN)
			this.tell(ant.player, 'The queen stays in the nest.');
		else if(this.blocked(this.link[here]))
			this.tell(ant.player, 'There is a rock on the entrance. Your ants will clear it.');
		else
			ant.at = this.link[here];
	} else if(this.food[here] && ant.energy < HUNGRY && !ant.food){
		this.eat(ant);
	} else if(this.food[here] && !ant.food && !ant.holds){
		this.takeFood(here);
		ant.food = true;
		this.tell(ant.player, 'You picked up food. Double-click in your nest to put it down, or press Eat.');
	} else if(ant.food && under(here)){
		if(this.putFood(here)) ant.food = false;
		else this.tell(ant.player, 'There is no more room for food here.');
	} else if(this.food[here]){
		this.tell(ant.player, ant.food ? 'You can only carry one piece of food.' : 'You carry something else already.');
	} else if(ant.holds && ant.holds !== 'rock' && under(here) && nestOf(here) === ant.side){
		this.drop(ant);
	} else if(ant.holds === 'rock' && under(here)){
		this.tell(ant.player, 'Rocks can only be put down outside.');
	} else if(ant.act_food){
		this.tell(ant.player, 'Another ant was here first. The food is gone.');
	}
	//Nothing more: outside, people double-click just to walk.
};

//The other way: digging up out of the nest. The hole comes out above the tunnel.
//Returns whether there is one now.
Sim.prototype.breakThrough = function(ant, bottom){
	var side = ant.side, own = this.entrances.filter(function(e){ return e.side === side; }), sim = this;
	if(this.link[bottom] >= 0)
		return true;
	if(own.length >= MAX_ENTRANCES){
		this.tell(ant.player, 'Your nest has enough entrances.');
		return false;
	}
	var x = xOf(bottom) % (W / 2) * 2, y = yOf(own[0].top);
	for(var n = 0; n < 2 * H; n++){
		var row = y + (n % 2 ? 1 : -1) * Math.ceil(n / 2);
		for(var dx = 0; dx < 2; dx++){
			var top = row * W + x + dx;
			if(row < 1 || row > H - 2 || !this.passable(top) || this.entrances.some(function(e){ return apart(e.top, top) <= 2; }))
				continue;
			this.clearFood(top);
			this.addEntrance(side, top);
			this.tell(ant.player, 'You broke through! A new entrance.');
			return true;
		}
	}
	this.tell(ant.player, 'You can not dig here.');
	return false;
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
		this.clearFood(here);
		this.addEntrance(side, here);
		this.tell(ant.player, 'A new entrance! Your diggers will join it to the nest.');
	}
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
	if(!colony.queen)
		return this.fadeAway(colony);
	if(this.landing === side)
		return;
	var ants = this.count(side);

	//eating. Breeders eat more, and do nothing for it
	colony.hunger += (ants + 2 + 2 * this.count(side, BREEDER)) * 0.0004;
	if(colony.hunger >= 1){
		colony.hunger -= 1;
		if(this.eatStored(side)){
			//how well they are fed depends on what is in store for each of them
			var fed = 45 + 55 * Math.min(1, 3 * (colony.stored + 1) / (ants + 1));
			colony.health += Math.max(-2, Math.min(2, fed - colony.health));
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
	colony.egg += rate * (1 + 0.5 * Math.min(1, colony.stored / (ants + 1)));		//a queen that is fed well lays more
	if(colony.egg >= EGG_TICKS && colony.stored > 2 + ants / 8 && colony.health > 25 && colony.brood.length < MAX_BROOD && ants + colony.brood.length < Math.min(MAX_ANTS, colony.tunnels)){
		colony.egg = 0;
		this.eatStored(side);
		var spot = colony.queen.at;
		for(i = 0; i < 2; i++){
			var n = this.step(spot, this.pick(8));
			if(n >= 0) spot = n;
		}
		var luck = this.random() * 100, caste = colony.caste;
		colony.brood.push({
			tile: spot,
			age: 0,
			kind: luck < caste.soldier ? SOLDIER : luck < caste.soldier + caste.breeder ? BREEDER : WORKER
		});
		colony.stats.laid++;
	}

	//growing up, faster with nurses
	var nurses = 0;
	for(i = 0; i < this.ants.length; i++)
		if(this.ants[i].side === side && this.ants[i].job === 'nurse' && this.ants[i].kind === WORKER && this.ants[i].player === null)
			nurses++;
	var growth = 0.6 + Math.min(1.4, colony.brood.length ? 2 * nurses / colony.brood.length : 0);
	for(i = colony.brood.length - 1; i >= 0; i--){
		var egg = colony.brood[i];
		egg.age += growth;
		if(egg.age >= GROW_TICKS){
			colony.brood.splice(i, 1);
			//young ants stay in the nest and nurse, see assignJobs
			this.addAnt(side, egg.kind, egg.tile).job = 'nurse';
			colony.stats.hatched++;
			egg.by = null;
		}
	}

	this.playersOf(side).forEach(function(player){
		if(!player.ant && --player.respawn <= 0)
			this.hatch(player);
	}, this);

	if(this.now % TPS === side){
		for(i = 0; i < LAYER; i++){
			colony.trail[i] = colony.trail[i] < 1 ? 0 : colony.trail[i] * 0.97;
			colony.alarm[i] = colony.alarm[i] < 1 ? 0 : colony.alarm[i] * 0.99;
		}
		this.runRooms(colony);
		colony.threat *= 0.985;
		this.assignJobs(colony);
		this.postSoldiers(colony);
		colony.stats.health += colony.health;
		colony.stats.seconds++;
		if(colony.call && this.now > colony.call.until) colony.call = null;
	}
	if(this.now % (5 * TPS))
		return;
	if(computer && !this.experiment){
		this.think(colony);
	} else if(!computer){
		if(colony.auto_jobs) this.planJobs(colony);
		if(colony.auto_caste) this.planCaste(colony);
	}
};

//Without a queen, the last ants of a colony get fewer and fewer.
Sim.prototype.fadeAway = function(colony){
	if(this.now % TPS)
		return;
	for(var i = 0; i < this.ants.length; i++)
		if(this.ants[i].side === colony.side && this.random() < 0.02){
			this.kill(this.ants[i], 'expired', '');
			return this.bury();
		}
};

Sim.prototype.starve = function(side){
	for(var i = this.ants.length - 1; i >= 0; i--){
		var ant = this.ants[i];
		if(ant.side === side && ant.kind !== QUEEN && ant.player === null){
			this.kill(ant, 'expired', '');
			this.bury();
			return;
		}
	}
	//nobody left to feed her
	this.colonies[side].queen.hp -= 10;
	if(this.colonies[side].queen.hp <= 0)
		this.bury();
};

//Moves workers between jobs until the shares match the behavior control. As with
//real ants, the young ones nurse, and the oldest go out to look for food.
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
	//Nobody waits for work: those the young and the tunnels do not need look for
	//food. Unless almost everybody is called inside, that is for their safety, or
	//a player has set the triangle by hand: then it is as the player says.
	colony.shelter = colony.behavior.forage < 10;
	if(!colony.shelter && colony.auto_jobs){
		want.nurse = Math.min(want.nurse, Math.ceil(0.7 * colony.brood.length) + 1);
		if(colony.dug && this.now - colony.dug < 10 * TPS)
			want.dig = Math.min(want.dig, 1 + jobs.dig.filter(function(ant){ return ant.target >= 0; }).length);
	}
	want.forage = Math.max(0, total - want.dig - want.nurse);
	var spare = [], job;
	//the lists go from old to young
	for(job in jobs)
		while(jobs[job].length > want[job])
			spare.push(job === 'forage' || job === 'dig' && jobs.nurse.length < want.nurse ? jobs[job].pop() : jobs[job].shift());
	spare.sort(function(a, b){ return a.id - b.id; });
	for(job in jobs)
		while(jobs[job].length < want[job] && spare.length){
			var ant = job === 'nurse' ? spare.pop() : spare.shift();
			ant.job = job;
			ant.target = -1;
			ant.path = null;
			jobs[job].push(ant);
		}
};

//What the colony needs right now. Also what the Auto buttons use.
//Some soldiers stay with the queen, some at the entrances, the others go out
//with the workers. The youngest have the safest place.
Sim.prototype.postSoldiers = function(colony){
	var side = colony.side, soldiers = this.ants.filter(function(ant){
		return ant.side === side && ant.kind === SOLDIER && ant.player === null && ant.leader === null && !ant.raiding;
	});
	var queen = Math.min(4, Math.ceil(soldiers.length / 5)), gates = 2 * this.entrances.filter(function(e){ return e.side === side; }).length;
	soldiers.reverse().forEach(function(ant, i){
		ant.guard = i < queen;
		ant.patrol = i >= queen + gates;
	});
};

Sim.prototype.planJobs = function(colony){
	if(colony.stored < 6)
		colony.behavior = {forage: 80, dig: 5, nurse: 15};
	else if(colony.tunnels < this.count(colony.side) + colony.brood.length + 10 || colony.rooms.some(function(room){ return !room.done; }) || this.roomNeeded(colony))
		colony.behavior = {forage: 50, dig: 30, nurse: 20};
	else
		colony.behavior = {forage: 60, dig: 10, nurse: 30};
};

Sim.prototype.planCaste = function(colony){
	//as real ants do: few soldiers in peace, more of them once others kill theirs
	var soldiers = this.count(colony.side) < 16 ? 15 : Math.round(20 + Math.min(20, 4 * colony.threat));
	colony.caste = {worker: 100 - soldiers, soldier: soldiers, breeder: 0};
};

//The computer's decisions, every five seconds.
Sim.prototype.think = function(colony){
	var side = colony.side, soldiers = this.count(side, SOLDIER);
	this.planJobs(colony);
	this.planCaste(colony);
	//Everybody gets underground when something big is coming. An easy opponent
	//does not think of that.
	if(this.event && this.event.kind !== 'rain' && this.level >= 1)
		colony.behavior = {forage: 0, dig: 50, nurse: 50};
	this.chooseCaptain(colony);
	if(!this.colonies[1 - side].queen)
		return;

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
	var need = Math.round(7 / this.level);
	//With a safe lead it is an all-out attack, workers and all. Also when the nest
	//is full: or two of the same size would look at each other for ever
	var ants = this.count(side), lead = ants >= Math.max(35, CROWD - this.now / TPS / 30) || ants >= 30 && ants > this.count(1 - side) * Math.max(1.15, 1.5 / this.level - this.now / TPS / 1800) + 6;
	if((soldiers < need && !lead) || this.now < FIRST_RAID / this.level || (colony.raided && this.now - colony.raided < RAID_TICKS / this.level))
		return;
	colony.raided = this.now;
	var sent = 0;
	this.ants.forEach(function(ant){
		if(ant.side !== side || ant.player !== null || ant.id === colony.captain) return;
		if(ant.kind === SOLDIER ? sent < soldiers - 3 : ant.kind === WORKER && !ant.food && (lead || ant.job === 'forage') && this.random() < (lead ? 0.8 : 0.3)){
			ant.called = false;
			ant.raiding = true;
			sent++;
		}
	}, this);
	this.say(1 - side, (side === RED ? 'Red' : 'Black') + (lead ? ' ants attack with everything they have!' : ' soldiers are marching on your nest!'));
};

//There is always one. If it dies, another ant is picked at random.
Sim.prototype.chooseCaptain = function(colony){
	var fit = this.ants.filter(function(ant){
		return ant.side === colony.side && ant.player === null && (ant.kind === WORKER || ant.kind === SOLDIER);
	});
	if(!fit.length || fit.some(function(ant){ return ant.id === colony.captain; }))
		return;
	var captain = fit[this.pick(fit.length)];
	captain.raiding = captain.called = false;
	colony.captain = captain.id;
	colony.call = null;		//those who followed the last one go their own way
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
			ant.task = ant.prey = null;
		}
		break;
	case 'act':
		if(ant && command.through){
			this.goThrough(ant);
		} else if(ant && tile >= 0){
			ant.breakout = -1;
			ant.hole = false;
			ant.task = ant.prey = null;
			tile = this.wayThrough(ant, tile);
			if(this.startTask(ant, tile, Number(command.ant)))
				break;
			//the top of the nest: dig up to it, then through it
			var local = x % (W / 2);
			if(yOf(tile) === H && this.terrain[tile] === DIRT && nestOf(tile) === player.side && under(ant.at) && local > 0 && local < W / 2 - 1){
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
			ant.task = null;
			ant.hole = true;
		}
		break;
	case 'put':		//down with what it carries, right where the ant is
		if(ant && ant.holds){
			tile = ant.next >= 0 ? ant.next : ant.at;
			ant.breakout = -1;
			ant.hole = false;
			ant.task = ant.prey = null;
			if(ant.holds === 'rock' && !under(tile)){
				this.startTask(ant, tile, 0);
			} else if(ant.holds !== 'rock' && !(under(tile) && nestOf(tile) === ant.side)){
				this.tell(ant.player, 'The young can only be put down in your nest.');
			} else {
				this.send(ant, tile, false);
				ant.act = tile;
			}
		}
		break;
	case 'eat':
		if(ant)
			this.eatSomething(ant);
		break;
	case 'alarm':
		player.alarm = !!command.on;
		if(ant && player.alarm && !under(ant.at))
			this.dropAlarm(colony, ant.at);
		break;
	case 'mark':	//when others should feed the yellow ant
		player.mark = Math.max(0, Math.min(MOST_MARK, Math.round(Number(command.at)) || 0));
		break;
	case 'look':	//an ant to tell about, or nothing
		player.look = Number(command.id) || null;
		break;
	case 'behavior':
		var f = Number(command.forage), d = Number(command.dig), n = Number(command.nurse);
		if(f >= 0 && d >= 0 && n >= 0 && f + d + n > 0 && isFinite(f + d + n)){
			var scale = 100 / (f + d + n);
			colony.behavior = {forage: f * scale, dig: d * scale, nurse: n * scale};
			colony.auto_jobs = false;
		}
		break;
	case 'caste':
		var w = Number(command.worker), s = Number(command.soldier), b = Number(command.breeder);
		if(w >= 0 && s >= 0 && b >= 0 && w + s + b > 0 && isFinite(w + s + b)){
			var part = 100 / (w + s + b);
			colony.caste = {worker: w * part, soldier: s * part, breeder: b * part};
			colony.auto_caste = false;
		}
		break;
	case 'auto':
		if(command.what === 'jobs'){
			colony.auto_jobs = !!command.on;
			if(command.on) this.planJobs(colony);
		} else if(command.what === 'caste'){
			colony.auto_caste = !!command.on;
			if(command.on) this.planCaste(colony);
		}
		break;
	case 'recruit':
		if(ant)
			this.recruit(player, Math.max(1, Math.min(20, Math.floor(Number(command.count)) || 5)));
		break;
	case 'release':
		this.release(player, !!command.half);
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

//A hole is larger than the one tile that leads through it: outside the rim
//belongs to it, in the nest the daylight and the grass next to it. When there
//can be no more holes, all of the grass leads to the closest one.
Sim.prototype.wayThrough = function(ant, tile){
	var side = ant.side, best = -1, least = Infinity, own = 0, sim = this;
	if(this.link[tile] >= 0 || this.food[tile] || ant.kind === QUEEN || under(tile) !== under(ant.at) || !under(tile) && ant.holds === 'rock')
		return tile;
	var grass = under(tile) && yOf(tile) === H && this.terrain[tile] === DIRT && nestOf(tile) === side;
	this.entrances.forEach(function(e){
		var hole = under(tile) ? e.bottom : e.top, far = apart(hole, tile);
		if(e.side === side) own++;
		if(under(tile) && (sim.colonies[e.side].exit[e.bottom] < 0 || nestOf(tile) !== e.side)) return;
		if((grass || !under(tile) && far <= 1 && sim.passable(tile) || tile === hole + W) && far < least){
			least = far;
			best = hole;
		}
	});
	return best >= 0 && (!grass || least <= 2 || own >= MAX_ENTRANCES) ? best : tile;
};

//The buttons Exit and Enter, and the sky over a nest: out by the closest way, or
//home. With whatever the ant carries.
Sim.prototype.goThrough = function(ant){
	var start = ant.next >= 0 ? ant.next : ant.at, inside = under(start), sim = this, best = null;
	ant.act = ant.breakout = -1;
	ant.hole = ant.digs = false;
	ant.path = ant.task = ant.prey = null;
	ant.work = 0;
	if(ant.kind === QUEEN)
		return this.tell(ant.player, 'The queen stays in the nest.');
	this.entrances.forEach(function(e){
		var hole = inside ? e.bottom : e.top;
		if(inside ? nestOf(hole) !== nestOf(start) : e.side !== ant.side) return;
		var path = sim.findPath(start, hole);
		//one with a rock on it only when there is no other
		var cost = path ? path.length + (sim.blocked(e.top) || sim.blocked(e.bottom) ? 1000 : 0) : Infinity;
		if(path && (!best || cost < best.cost)) best = {cost: cost, path: path, hole: hole};
	});
	if(!best)
		return this.tell(ant.player, inside ? 'There is no way out. Double-click the grass at the top of the nest to dig one.' : 'There is no way to your nest.');
	ant.path = best.path;
	ant.act = best.hole;
};

//Double clicks that mean something other than walking there: another ant, a
//rock, the young, or the yellow ant itself. id: the ant that was clicked, if any
Sim.prototype.startTask = function(ant, tile, id){
	var sim = this, side = ant.side, start = ant.next >= 0 ? ant.next : ant.at, other = null;
	if(ant.kind === QUEEN)
		return false;
	function go(what, target, beside){
		var path = null;
		if(beside && apart(start, target) > 1){
			for(var d = 0; d < 8; d++){
				var n = sim.step(target, d);
				var way = n >= 0 ? sim.findPath(start, n) : null;
				if(way && (!path || way.length < path.length)) path = way;
			}
		} else {
			path = beside ? [] : sim.findPath(start, target);
		}
		ant.act = -1;
		ant.path = path;
		ant.digs = false;
		if(path) ant.task = {what: what, tile: target};
		else sim.tell(ant.player, 'There is no way to get there.');
		return true;
	}
	if(!under(tile) && ant.holds === 'rock')
		return go('drop', tile, true);
	if(!under(tile) && !this.blocked(tile) && LIFT[this.terrain[tile]] !== undefined && !ant.food && !ant.holds)
		return go('lift', tile, true);
	if(!under(tile) && !this.blocked(tile) && isRock(this.terrain[tile]) && LIFT[this.terrain[tile]] === undefined)
		this.tell(ant.player, this.terrain[tile] === BOULDER ? 'Nobody can move a boulder. Walk around it.' : 'This rock is too heavy. You can lift the small round ones.');
	var self = id === ant.id || tile === start, meal = self && ant.food && ant.energy < HUNGRY;
	if(this.link[tile] >= 0 || this.food[tile] && !meal)
		return false;
	if(self && !(under(tile) && (ant.holds || ant.food && ant.energy >= HUNGRY))){
		this.eatSomething(ant);
		return true;
	}
	for(var i = 0; i < this.ants.length; i++)
		if(this.ants[i].id === id && apart(this.ants[i].at, tile) <= 2) other = this.ants[i];
	if(other && other.side !== side){
		ant.task = {what: 'ant', id: id, tries: 60};
		ant.act = -1;
		ant.path = null;
		return true;
	}
	if(under(tile) && nestOf(tile) === side && !ant.food && !ant.holds && this.colonies[side].brood.some(function(egg){ return egg.tile === tile; }))
		return go('brood', tile, false);
	var bugs = this.bugs.filter(function(bug){ return bug.kind !== Sim.SOW_BUG && apart(bug.at, tile) <= 1; });
	if(bugs.length) ant.prey = bugs[0];		//and walk there
	if(other && other.player === null && other.kind !== QUEEN && !ant.food && !ant.holds && ant.energy < 90){
		ant.task = {what: 'ant', id: id, tries: 12};
		ant.act = -1;
		ant.path = null;
		return true;
	}
	return false;
};

Sim.prototype.send = function(ant, tile, digs){
	ant.work = 0;
	ant.digs = digs;
	ant.path = tile < 0 ? null : this.findPath(ant.next >= 0 ? ant.next : ant.at, tile, digs);
	if(!ant.path)
		this.tell(ant.player, 'There is no way to get there.');
	else if(ant.kind === QUEEN && this.landing !== ant.side && ant.path.some(function(n){ return !under(n); })){
		ant.path = null;
		this.tell(ant.player, 'The queen stays in the nest.');
	}
};

Sim.prototype.recruit = function(player, wanted){
	var leader = player.ant, home = this.colonies[player.side].home;
	function distance(ant){
		var near = apart(ant.at, leader.at);
		return near < 999 ? near : 100 + Math.abs(home[ant.at] - home[leader.at]);
	}
	var free = this.ants.filter(function(ant){
		return ant.side === player.side && ant.player === null && ant.kind !== QUEEN && ant.kind !== BREEDER && ant.leader === null && !ant.raiding;
	}).sort(function(a, b){ return distance(a) - distance(b); }).slice(0, wanted);
	free.forEach(function(ant){
		ant.leader = player.id;
		ant.called = false;
		ant.target = -1;
		ant.path = null;
	});
	this.tell(player.id, free.length ? free.length + (free.length === 1 ? ' ant follows you.' : ' ants follow you.') : 'There is nobody left to recruit.');
};

//Everybody a player leads goes back to work, also from a raid. Or half of them.
Sim.prototype.release = function(player, half){
	var led = this.ants.filter(function(ant){ return ant.leader === player.id; });
	led.slice(0, half ? Math.ceil(led.length / 2) : led.length).forEach(function(ant){
		ant.leader = null;
		ant.raiding = false;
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
	if(!me || !other || other.side !== player.side || other.player !== null || this.landing === player.side)
		return;
	this.drop(me);
	this.putEgg(other);
	this.putCorpse(other);
	other.fetch = null;
	if(me.kind === QUEEN) this.leaveQueen(me);
	if(other.kind === QUEEN) this.colonies[player.side].taken = other.at;
	me.task = me.prey = null;
	['at', 'next', 'gone', 'dir', 'food', 'kind'].forEach(function(key){
		var keep = me[key]; me[key] = other[key]; other[key] = keep;
	});
	var hp = me.hp - PLAYER_BONUS_HP;
	me.hp = other.hp + PLAYER_BONUS_HP;
	other.hp = Math.max(1, Math.min(HP[other.kind], hp));
	if(me.kind === QUEEN || other.kind === QUEEN){
		this.colonies[player.side].queen = me.kind === QUEEN ? me : other;
		other.leader = null;
		other.raiding = other.called = false;
		this.fields_stale = true;
	}
	me.path = other.path = null;
	me.act = other.target = -1;
	this.tell(player.id, me.kind === QUEEN ? 'You are the queen now. Move deeper into the nest to be safe, but not where water can reach you.' :
		'You are a ' + NAMES[me.kind] + ' now.');
};

//A queen stays where a player took her.
Sim.prototype.leaveQueen = function(queen){
	var colony = this.colonies[queen.side], at = queen.next >= 0 ? queen.next : queen.at;
	if(under(at) && nestOf(at) === queen.side && this.link[at] < 0 && at !== colony.taken) colony.royal = at;
};

Sim.prototype.place = function(what, tile){
	//living things can be put next to a rock by clicking on it
	if(/^(black|red|spider|caterpillar|sowbug)$/.test(what) && !under(tile))
		tile = this.nearestOpen(tile);
	if(tile < 0)
		return;
	switch(what){
	case 'food':
		if(this.link[tile] < 0) this.putFood(tile);
		break;
	case 'pile':
		if(!under(tile)) this.scatter(tile, 20);
		break;
	case 'caterpillar': case 'sowbug':
		if(!under(tile) && this.bugs.length < 40)
			this.addBug(what === 'sowbug' ? Sim.SOW_BUG : Sim.CATERPILLAR, tile);
		break;
	case 'antlion':
		var x = xOf(tile), y = yOf(tile);
		if(x > 0 && x < W - 1 && y > 0 && y < H - 1 && this.bugs.length < 40 &&
				!this.pitAt(tile) && !this.entrances.some(function(e){ return apart(e.top, tile) <= 2; }))
			this.digPit(tile);
		break;
	case 'fill':
		if(under(tile) && this.terrain[tile] === TUNNEL && this.link[tile] < 0 && !this.ants.some(function(ant){ return ant.at === tile || ant.next === tile; })){
			this.clearFood(tile);
			this.terrain[tile] = DIRT;
			this.colonies[nestOf(tile)].tunnels--;
			this.colonies.forEach(function(colony){
				colony.brood = colony.brood.filter(function(egg){ return egg.tile !== tile; });
			});
			this.fields_stale = true;
			this.version.map++;
		}
		break;
	case 'trail': case 'alarm':
		if(!under(tile))
			this.colonies.forEach(function(colony){ colony[what][tile] = Math.min(255, colony[what][tile] + 120); });
		break;
	case 'rain': case 'mower': case 'feet': case 'spray':
		if(!under(tile) && !this.event) this.startEvent(what, tile);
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
		if(!under(tile) && this.link[tile] < 0 && this.passable(tile) && this.first[tile] < 0 && !this.pitAt(tile)){
			this.clearFood(tile);
			this.terrain[tile] = FIRST_ROCK + this.pick(ROCKS);
			this.fields_stale = true;
			this.version.map++;
		}
		break;
	case 'boulder':
		if(under(tile)) break;
		var sim = this, tiles = this.boulderAt(Math.min(xOf(tile), W - 4), Math.min(yOf(tile), H - 3));
		if(tiles.some(function(n){
			return !sim.passable(n) || sim.link[n] >= 0 || sim.pitAt(n) || sim.ants.some(function(ant){ return ant.at === n || ant.next === n; });
		})) break;
		tiles.forEach(function(n){
			sim.clearFood(n);
			sim.terrain[n] = BOULDER;
		});
		this.fields_stale = true;
		this.version.map++;
		break;
	case 'clear':
		if(!under(tile)){
			this.clearFood(tile);
			if(this.terrain[tile] >= GROUNDS){
				this.bare(tile);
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

var SAVED = ['level', 'experiment', 'house', 'campaign', 'landing', 'seed', 'now', 'next_id', 'over', 'winner', 'entrances', 'surface_food',
	'spider', 'spider_due', 'bugs', 'caterpillar_due', 'lion_due', 'event', 'event_due', 'water', 'corpses', 'version'];

//not worth sending: it can be worked out again
var UNSAVED = {home: true, exit: true, nursery: true, store: true, ways: true, shelf: true, spare: true, messy: true, restock: true, rally: true, queen: true, trail: true, alarm: true};

var ANT_SAVED = ['id', 'side', 'kind', 'at', 'next', 'gone', 'dir', 'hp', 'food', 'job', 'heading', 'guard', 'leader', 'raiding', 'called', 'player'];

function digits(numbers){
	return Array.prototype.map.call(numbers, function(n){ return n.toString(36); }).join('');
}
function fromDigits(text){
	return Array.prototype.map.call(text, function(digit){ return parseInt(digit, 36); });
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
		if(ant.player !== null && ant.player !== without) row.push(ant.energy, ant.holds);
		return row;
	});
	this.colonies.forEach(function(colony){
		var copy = {};
		for(var key in colony)
			if(!UNSAVED[key]) copy[key] = colony[key];
		['trail', 'alarm'].forEach(function(kind){
			copy[kind] = [];		//tile, strength, tile, strength...
			colony[kind].forEach(function(scent, i){
				if(scent >= 1) copy[kind].push(i, Math.round(scent));
			});
		});
		out.colonies.push(copy);
	});
	for(var id in this.players){
		var player = this.players[id];
		if(id === without) continue;
		out.players.push({id: id, side: player.side, name: player.name, respawn: player.respawn, show_scent: player.show_scent, alarm: player.alarm, mark: player.mark});
	}
	return JSON.parse(JSON.stringify(out));	//nothing shared with the running game
};

Sim.load = function(data){
	var sim = new Sim({seed: 1});
	data = JSON.parse(JSON.stringify(data));
	SAVED.forEach(function(key){ if(data[key] !== undefined) sim[key] = data[key]; });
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
		ant.called = !!ant.called;
		ant.alarmed = false;
		if(ant.player !== null){
			ant.energy = row[ANT_SAVED.length];
			ant.holds = row[ANT_SAVED.length + 1];
			ant.act = -1;
			ant.task = ant.prey = null;
		}
		return ant;
	});
	data.colonies.forEach(function(colony, side){
		for(var key in colony)
			if(!UNSAVED[key]) sim.colonies[side][key] = colony[key];
		['trail', 'alarm'].forEach(function(kind){
			sim.colonies[side][kind].fill(0);
			for(var i = 0; i < colony[kind].length; i += 2)
				sim.colonies[side][kind][colony[kind][i]] = colony[kind][i + 1];
		});
		sim.colonies[side].queen = null;
		if(!colony.rooms) sim.colonies[side].rooms = [];		//an older game: they dig new ones
		sim.ants.forEach(function(ant){
			if(ant.side !== side) return;
			sim.colonies[side].brood.forEach(function(egg){
				if(egg.by === ant.id) ant.egg = egg;
			});
			sim.corpses.forEach(function(corpse){
				if(corpse.by === ant.id) ant.corpse = corpse;
			});
		});
	});
	sim.players = {};
	data.players.forEach(function(player){
		player.ant = null;
		player.follow = null;
		player.follow_from = -1;
		player.messages = [];
		player.look = null;
		sim.players[player.id] = player;
	});
	sim.ants.forEach(function(ant){
		ant.path = null;
		ant.target = -1;
		if(ant.kind === QUEEN) sim.colonies[ant.side].queen = ant;
		if(ant.player !== null) sim.players[ant.player].ant = ant;
	});
	//clients must fetch everything again
	sim.version = {map: sim.version.map + 1000, food: sim.version.food + 1000, stats: 0};
	sim.updateFields();
	sim.colonies.forEach(function(colony){
		if(colony.call) sim.fill(colony.rally, [colony.call.tile]);
	});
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
		house: this.house,
		landing: this.landing === side,
		version: {map: this.version.map, food: this.version.food, stats: Math.floor(this.now / (5 * TPS))},
		//id and everything else packed in one number, see Sim.unpack
		ants: [],
		players: Object.keys(this.players).map(function(key){
			var other = sim.players[key];
			var out = {id: key, side: other.side, name: other.name, ant: other.ant ? other.ant.id : -1};
			if(other.ant && other.ant.holds) out.holds = other.ant.holds === 'rock' ? 'rock' : 'young';
			return out;
		}),
		brood: [],
		//tile, side and kind, and the ant that carries it out
		corpses: this.corpses.map(function(corpse){ return [corpse.tile, corpse.side + 2 * corpse.kind, corpse.by || 0]; }),
		carried: [],	//the young that nurses carry: the ant, and how old they are
		spider: this.spider ? place(this.spider).concat(this.spider.rest ? 1 : 0) : null,
		//x, y, direction, kind, and whether it is busy: rolled up, held, or eating
		bugs: this.bugs.map(function(bug){
			return place(bug).concat(bug.kind, bug.kind === Sim.CATERPILLAR ? (bug.crowd ? 1 : 0) : bug.kind === Sim.ANT_LION ? (bug.full ? 1 : 0) : bug.rest ? 1 : 0);
		}),
		event: this.event,
		water: this.water,
		colonies: this.colonies.map(function(c){
			return {
				health: Math.round(c.health),
				workers: sim.count(c.side, WORKER),
				soldiers: sim.count(c.side, SOLDIER),
				breeders: sim.count(c.side, BREEDER),
				brood: c.brood.length,
				food: c.stored,
				queen: c.queen ? Math.max(0, Math.min(100, Math.ceil(100 * c.queen.hp / HP[QUEEN]))) : 0,
				queen_at: c.queen ? c.queen.at : -1
			};
		}),
		behavior: colony.behavior,
		caste: colony.caste,
		auto: [colony.auto_jobs, colony.auto_caste],
		alarm: player.alarm,
		mark: player.mark,
		messages: player.messages.slice(),
		you: me ? {
			id: me.id,
			at: me.at,
			kind: me.kind,
			energy: Math.round(me.energy),
			food: me.food,
			holds: me.holds ? (me.holds === 'rock' ? 'rock' : 'young') : null,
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
			if(egg.by) out.carried.push([egg.by, Math.floor(3 * egg.age / GROW_TICKS)]);
			else out.brood.push([egg.tile, Math.floor(3 * egg.age / GROW_TICKS)]);
		});
	if(seen.map !== this.version.map){
		out.terrain = digits(this.terrain);
		out.entrances = this.entrances.map(function(e){ return [e.side, e.top, e.bottom]; });
	}
	if(seen.food !== this.version.food){
		out.food = [];		//tile and how many pieces in one number, see Sim.piles
		for(i = 0; i < CELLS; i++)
			if(this.food[i]) out.food.push(i + CELLS * (this.food[i] - 1));
	}
	//tile and strength; the alarm scent as negative numbers
	if((player.show_scent || player.alarm) && this.now % 20 === 0){
		out.scent = [];
		for(i = 0; i < LAYER; i++){
			if(player.show_scent && colony.trail[i] >= 6) out.scent.push(i, Math.round(colony.trail[i]));
			if(colony.alarm[i] >= 8) out.scent.push(i, -Math.round(colony.alarm[i]));
		}
	}
	if(seen.stats !== out.version.stats){
		out.stats = this.colonies.map(function(c){ return c.stats; });
		out.surface_food = this.surface_food;
	}
	if(player.look !== null)
		out.look = this.describe(player.look);
	return out;
};

//What an ant is and does, for the player who points at it.
Sim.prototype.describe = function(id){
	var ant = null;
	this.ants.forEach(function(other){ if(other.id === id) ant = other; });
	if(!ant)
		return null;
	var colony = this.colonies[ant.side], player = this.players[ant.player], does;
	if(ant.fighting) does = 'Fighting';
	else if(player) does = 'Follows the orders of ' + player.name;
	else if(ant.kind === QUEEN) does = colony.royal >= 0 && ant.at !== colony.royal ? 'Moves to her chamber' : 'Lays eggs';
	else if(ant.kind === BREEDER) does = 'Waits for the mating flight';
	else if(ant.leader !== null) does = ant.raiding ? 'Attacking' : 'Follows ' + (this.players[ant.leader] || {name: 'you'}).name;
	else if(ant.raiding) does = 'Attacking';
	else if(ant.called) does = colony.call && colony.call.war ? 'Called to fight' : 'Called to food';
	else if(ant.alarmed) does = 'Alarmed: on guard';
	else if(ant.food) does = ant.tidy ? 'Brings food to the store' : 'Takes food home';
	else if(ant.corpse) does = 'Carries a dead ant out';
	else if(ant.egg) does = 'Brings the young to the nursery';
	else if(ant.kind === SOLDIER) does = ant.guard ? 'Guards the queen' : ant.patrol && !colony.shelter ? 'Goes out with the workers' : 'Guards the entrance';
	else does = {forage: 'Looks for food', dig: 'Digs', nurse: 'Nurses the young'}[ant.job];
	var name = (ant.side ? 'Red ' : 'Black ') + (ant.kind === BREEDER ? (ant.id % 2 ? 'male' : 'young queen') : NAMES[ant.kind]);
	if(player) name = 'Yellow ant, a ' + NAMES[ant.kind];
	else if(ant.id === colony.captain && !this.playersOf(ant.side).length) name = (ant.side ? 'Red' : 'Black') + ' Captain';
	var most = HP[ant.kind] + (player ? PLAYER_BONUS_HP : 0);
	return {id: id, name: name, does: does, health: Math.max(1, Math.min(100, Math.round(100 * ant.hp / most)))};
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
Sim.BREEDER = BREEDER;
Sim.HP = HP;
Sim.SPEED = SPEED;
Sim.PEBBLE = PEBBLE;
Sim.GROUNDS = GROUNDS;
Sim.PLANTS = PLANTS;
Sim.BOULDER = BOULDER;
Sim.TUFT = TUFT;
Sim.FERN = FERN;
Sim.LEAVES = LEAVES;
Sim.TWIG = TWIG;
Sim.PEBBLES = PEBBLES;
Sim.BARE = BARE;
Sim.FULL = FULL;
Sim.MARK = MARK;
Sim.MOST_MARK = MOST_MARK;
Sim.isRock = isRock;
Sim.terrainOf = fromDigits;
//the food in a snapshot, as [tile, pieces]
Sim.piles = function(food){ return food.map(function(n){ return [n % CELLS, Math.floor(n / CELLS) + 1]; }); };
Sim.MAX_ANTS = MAX_ANTS;

Sim.help = {xOf: xOf, yOf: yOf, under: under, inside: inside, apart: apart, nestOf: nestOf};

if(typeof module !== 'undefined' && module.exports){
	module.exports = Sim;
	require('./Nature.js');
	require('./Nest.js');
} else {
	root.Sim = Sim;
}

})(this);
