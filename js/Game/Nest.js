/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * The nest: how ants dig it, what its rooms are for, and who carries what
 * where. A colony starts in one chamber. When it needs a room, it digs one:
 *	- a chamber for the queen, far from the entrance but above the floods;
 *	- a nursery, where nurses bring the eggs she lays;
 *	- stores for the food, one more whenever they fill up.
 * The first chamber stays a store. The dead are carried out, away from the
 * entrance, as real ants do. Part of the rules, so nothing is drawn here.
 */
(function(Sim){

var W = Sim.W, H = Sim.H, LAYER = Sim.LAYER, CELLS = LAYER * 2, TPS = Sim.TPS;
var xOf = Sim.help.xOf, yOf = Sim.help.yOf, under = Sim.help.under, inside = Sim.help.inside, apart = Sim.help.apart, nestOf = Sim.help.nestOf;
var DIRT = 0, TUNNEL = 1, DIG_TICKS = 30;

//The way ants dig, as in SimAnt: long passages, mostly slanted, that bend a
//little now and then, with solid earth between them and small chambers here and
//there. The directions go around in a circle, so the next ones are 45 degrees off.
var ROUND = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
var LIKELY = [2, 4, 1, 4, 2, 2, 0, 2];

//from, to: the rows for the middle of a room, counted from the top of the nest.
//Rain floods the last Sim.DEEP rows. steps: at least this far from the entrance
var ROOMS = {
	queen: {from: 12, to: 17, steps: 14},
	brood: {from: 7, to: 17, steps: 8},
	food: {from: 5, to: 17, steps: 6, large: true}
};
var MAX_ROOMS = 10;

//The tiles of a room, slanted to one side like the passages.
function shape(kind, middle, slant){
	var out = [middle, middle - 1, middle + 1], large = ROOMS[kind].large, dx;
	for(dx = large ? -1 : 0; dx <= 2; dx++) out.push(middle + W + dx * slant, middle - W - dx * slant);
	if(large) out.push(middle - 2, middle + 2);
	return out;
}

function beside(i, dir){
	return i + ROUND[dir][1] * W + ROUND[dir][0];
}

/*
 * What is needed
 */

Sim.prototype.roomsOf = function(colony, kind){
	return colony.rooms.filter(function(room){ return room.kind === kind; });
};

//The kind of room the colony should dig next, or null.
Sim.prototype.roomNeeded = function(colony){
	if(colony.rooms.length >= MAX_ROOMS || !colony.queen || colony.rooms.some(function(room){ return !room.done; }))
		return null;		//one after the other
	if(colony.royal < 0 && !this.roomsOf(colony, 'queen').length)
		return 'queen';
	var cots = 0;
	this.roomsOf(colony, 'brood').forEach(function(room){ cots += room.tiles.length; });
	if(!cots)
		return 'brood';
	if(!this.roomsOf(colony, 'food').length || this.shelves(colony, true).length < 4)
		return 'food';
	return colony.brood.length > cots * 1.6 ? 'brood' : null;
};

//The tiles where food belongs, on heaps. free: only those with room for more
Sim.prototype.shelves = function(colony, free){
	var out = [], sim = this, queen = colony.queen ? colony.queen.at : -1;
	colony.rooms.forEach(function(room){
		if(room.done && (room.kind === 'food' || room.kind === 'first'))
			room.tiles.forEach(function(tile){
				if(sim.terrain[tile] === TUNNEL && sim.link[tile] < 0 && !(free && (sim.food[tile] >= Sim.FULL || tile === queen))) out.push(tile);
			});
	});
	return out;
};

//The ways to the nursery and to the next free place for food.
Sim.prototype.updateRooms = function(colony){
	var sim = this, cots = [], shelves = this.shelves(colony, true), all = this.shelves(colony), i;
	function dry(tile){ return !sim.wet(tile, 2); }
	colony.restock = false;
	this.roomsOf(colony, 'brood').forEach(function(room){
		if(room.done) cots = cots.concat(room.tiles);
	});
	this.fill(colony.nursery, cots.filter(function(tile){ return sim.terrain[tile] === TUNNEL && dry(tile); }));
	colony.shelf.fill(0);
	all.forEach(function(tile){ colony.shelf[tile] = 1; });
	shelves = shelves.filter(dry);
	colony.spare = shelves.length;
	//The chamber everything began in is on the way: a few heaps there, and the
	//rest goes to the stores, as long as there is room in them
	var stores = [];
	this.roomsOf(colony, 'food').forEach(function(room){ if(room.done) stores = stores.concat(room.tiles); });
	if(shelves.some(function(tile){ return stores.indexOf(tile) >= 0; })){
		this.roomsOf(colony, 'first').forEach(function(room){ stores = stores.concat(room.tiles.slice(0, 4)); });
		shelves = shelves.filter(function(tile){ return stores.indexOf(tile) >= 0; });
	}
	colony.messy = false;
	var first = LAYER + colony.side * W / 2;
	for(var y = 1; y < H - 1 && colony.spare; y++)
		for(var x = 1; x < W / 2 - 1; x++){
			i = first + y * W + x;
			if(sim.food[i] && !colony.shelf[i]) colony.messy = true;
		}
	if(!shelves.length){
		//everything is full: leave it close to a store, but not with the queen
		//or the young, nor in the way at the entrance
		var taken = {};
		colony.rooms.forEach(function(room){
			if(room.kind === 'queen' || room.kind === 'brood') room.tiles.forEach(function(tile){ taken[tile] = true; });
		});
		[2, 6, H].some(function(far){
			for(i = LAYER + 5 * W; i < CELLS; i++)
				if(sim.terrain[i] === TUNNEL && nestOf(i) === colony.side && sim.food[i] < Sim.FULL && !taken[i] && dry(i) &&
						(!all.length || all.some(function(tile){ return apart(tile, i) <= far; }))) shelves.push(i);
			return shelves.length > 0;
		});
	}
	this.fill(colony.store, shelves);
	//and the way to each room by itself, see wayToStore
	colony.ways = colony.rooms.map(function(room){
		var tiles = room.done ? room.tiles.filter(function(tile){ return shelves.indexOf(tile) >= 0; }) : [];
		if(!tiles.length) return null;
		var way = new Int16Array(CELLS);
		sim.fill(way, tiles);
		return way;
	});
};

//An ant with food picks a room once and stays with it as long as it has space.
//If it went to the closest free place all the time, everybody would turn around
//whenever a piece is eaten in the first chamber, and again when that is filled:
//they would run to and fro there and never put anything down.
Sim.prototype.wayToStore = function(ant, colony){
	var ways = colony.ways, best = under(ant.at) ? ways[ant.room] : null, i;
	if(!best || best[ant.at] < 0){
		best = null;
		for(i = 0; i < ways.length && under(ant.at); i++)
			if(ways[i] && ways[i][ant.at] >= 0 && (!best || ways[i][ant.at] < best[ant.at])){
				best = ways[i];
				ant.room = i;
			}
	}
	return best || (colony.store[ant.at] >= 0 ? colony.store : colony.home);
};

//every second
Sim.prototype.runRooms = function(colony){
	if(colony.restock || this.water)
		this.updateRooms(colony);
	if(colony.royal < 0){
		var room = this.roomsOf(colony, 'queen')[0];
		if(room && room.done){
			colony.royal = room.at;
			this.say(colony.side, 'The queen gets a chamber of her own, deep in the nest.');
		}
	}
};

/*
 * Who does what
 */

//The queen walks to her chamber, and away from water. She stays where a player
//took her.
Sim.prototype.runQueen = function(queen){
	var colony = this.colonies[queen.side];
	if(this.landing === queen.side || !under(queen.at) || !this.walk(queen, Sim.SPEED.queen))
		return;
	if(queen.at !== queen.was){
		queen.was = queen.at;
		this.fields_stale = true;		//the way to the queen is a new one
	}
	if(queen.fighting)
		return;
	if(this.wet(queen.at, 2)){
		queen.path = null;
		this.descend(queen, colony.exit);
		return;
	}
	if(colony.royal < 0 || queen.at === colony.royal || this.wet(colony.royal, 2))
		return;
	if(!queen.path || !queen.path.length){
		if(this.now % TPS) return;
		queen.path = this.findPath(queen.at, colony.royal);
		if(!queen.path) return;
	}
	var n = queen.path.shift();
	if(this.passable(n)) this.walkTo(queen, n);
	else queen.path = null;
};

Sim.prototype.runCarrier = function(ant, colony){
	var way = this.wayToStore(ant, colony);
	if(!under(ant.at)){
		//the way back, for others to follow
		colony.trail[ant.at] = Math.min(255, colony.trail[ant.at] + 60);
	} else if(this.link[ant.at] < 0 && this.food[ant.at] < Sim.FULL && way[ant.at] === 0 && way !== colony.home){
		this.putFood(ant.at);
		ant.food = false;
		ant.room = -1;
		if(!ant.tidy) colony.stats.gathered++;
		ant.tidy = false;
		return;
	}
	if(!this.descend(ant, way))
		this.wander(ant);	//somebody was faster
};

//Puts down the egg an ant carries.
Sim.prototype.putEgg = function(ant){
	if(ant.egg) ant.egg.by = null;
	ant.egg = null;
};

//Nurses bring the eggs from the queen to the nursery, and tidy up.
Sim.prototype.runNurse = function(ant, colony){
	var egg = ant.egg, sim = this;
	if(egg){
		if(colony.brood.indexOf(egg) < 0){		//hatched, or somebody took it
			ant.egg = null;
		} else if(colony.nursery[ant.at] < 0){
			this.putEgg(ant);
		} else if(colony.nursery[ant.at] > 0){
			this.descend(ant, colony.nursery);
		} else if(this.random() < 0.15 || !colony.brood.some(function(other){ return other !== egg && other.tile === ant.at; })){
			this.putEgg(ant);
		} else {
			this.wander(ant, function(n){ return colony.nursery[n] === 0; });
		}
		return;
	}
	if(ant.fetch){
		egg = ant.fetch;
		if(egg.by || colony.brood.indexOf(egg) < 0 || !ant.path){
			ant.fetch = ant.path = null;
		} else if(ant.path.length){
			var n = ant.path.shift();
			if(this.passable(n)) return this.walkTo(ant, n);
			ant.fetch = ant.path = null;
		} else {
			ant.fetch = ant.path = null;
			if(egg.tile === ant.at){
				egg.by = ant.id;
				ant.egg = egg;
				return;
			}
		}
	}
	if(colony.nursery[ant.at] >= 0){
		var others = this.ants, lost = colony.brood.filter(function(egg){
			return !egg.by && colony.nursery[egg.tile] > 0 && !others.some(function(other){ return other.fetch === egg; });
		})[0];
		if(lost){
			ant.path = this.findPath(ant.at, lost.tile);
			ant.fetch = ant.path ? lost : null;
			return;
		}
	}
	this.runIdle(ant, colony, true);
};

//In the nest with nothing special to do. tidy: bring food lying about to a store
Sim.prototype.runIdle = function(ant, colony, tidy){
	var sim = this;
	function astray(tile){ return under(tile) && sim.food[tile] && !colony.shelf[tile] && sim.link[tile] < 0; }
	if(tidy && colony.messy && colony.spare){
		if(astray(ant.at)){
			this.takeFood(ant.at);
			ant.food = ant.tidy = true;
			return;
		}
		var n = this.random() < 0.6 ? this.seek(ant.at, 12, astray) : -1;
		if(n >= 0)
			return this.walkTo(ant, n);
	}
	if(tidy && this.corpses.length && this.findCorpse(ant, colony))
		return;
	if(this.random() < 0.3)
		return;		//busy with the brood
	//most are with the young, some with the queen
	var young = tidy && ant.id % 3 && colony.nursery[ant.at] >= 0, field = young ? colony.nursery : colony.home, most = young ? 1 : 4;
	if(field[ant.at] > most)
		this.descend(ant, field);
	else
		this.wander(ant, function(n){ return field[n] >= 0 && field[n] <= most; });
};

/*
 * The dead. Ants bring them outside, to a heap away from the entrance.
 */

var HEAP = 6;		//steps from the entrance

//Returns whether there is one to look after.
Sim.prototype.findCorpse = function(ant, colony){
	var sim = this;
	function lies(tile){
		return sim.corpses.some(function(corpse){ return corpse.tile === tile && !corpse.by && under(tile); });
	}
	if(lies(ant.at)){
		ant.corpse = this.corpses.filter(function(corpse){ return corpse.tile === ant.at && !corpse.by; })[0];
		ant.corpse.by = ant.id;
		return true;
	}
	if(!this.corpses.some(function(corpse){ return !corpse.by && under(corpse.tile) && nestOf(corpse.tile) === colony.side; }))
		return false;
	var n = this.seek(ant.at, 20, lies);
	if(n < 0)
		return false;
	this.walkTo(ant, n);
	return true;
};

Sim.prototype.putCorpse = function(ant){
	if(ant.corpse) ant.corpse.by = null;
	ant.corpse = null;
};

Sim.prototype.runUndertaker = function(ant, colony){
	ant.corpse.tile = ant.at;
	var far = colony.exit[ant.at];
	if(ant.leader !== null || ant.raiding || ant.called || far < 0 || !under(ant.at) && far >= HEAP)
		return this.putCorpse(ant);
	if(under(ant.at))
		this.descend(ant, colony.exit);
	else	//away from the entrance
		this.wander(ant, function(n){ return colony.exit[n] >= far; });
};

//Outside they are gone after a while. In the nest too, when nobody comes.
Sim.prototype.runCorpses = function(){
	if(!this.corpses.length || this.now % TPS)
		return;
	this.corpses = this.corpses.filter(function(corpse){
		corpse.age += under(corpse.tile) ? 1 : 4;
		return corpse.by || corpse.age < 150;
	});
};

/*
 * Digging
 */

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
			colony.dug = this.now;		//see assignJobs
			this.runIdle(ant, colony, true);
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
	var i, sim = this;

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
	//then rooms, then more passages, but not much more than needed
	i = this.digSpot(colony, colony.tunnels > 40 + 1.6 * this.count(colony.side));
	if(i >= 0)
		this.aimDig(ant, i);
};

//The next tile to dig, or -1. Rooms come first. Otherwise the nest grows at a
//few places at a time. enough: only what is needed for a room
Sim.prototype.digSpot = function(colony, enough){
	var faces = colony.faces, sim = this, i, face;
	function free(tile){
		return !sim.wet(tile, 2) && !sim.ants.some(function(ant){ return ant.target === tile; });
	}
	for(i = faces.length - 1; i >= 0; i--)
		if(!this.advance(colony, faces[i])) faces.splice(i, 1);
	if(!this.now || this.now - colony.looked >= 3 * TPS){
		colony.looked = this.now;
		var kind = this.roomNeeded(colony);
		if(kind) this.planRoom(colony, kind);
	}
	for(i = 0; i < faces.length; i++){
		//two or three ants can work on a room together
		var ready = faces[i].plan ? faces[i].plan.filter(function(tile){ return sim.terrain[tile] === DIRT && sim.reached(colony, tile) && free(tile); }) : [];
		if(ready.length) return ready[0];
	}
	if(enough)
		return -1;
	faces = faces.filter(function(face){ return !face.plan; });
	while(faces.length < Math.min(4, 2 + Math.floor(colony.tunnels / 60))){
		face = this.newFace(colony);
		if(!face) break;
		faces.push(face);
		colony.faces.push(face);
	}
	faces = faces.filter(function(face){ return free(face.next); });
	return faces.length ? faces[this.pick(faces.length)].next : -1;
};

//can an ant stand next to this dirt?
Sim.prototype.reached = function(colony, tile){
	for(var d = 0; d < 8; d++){
		var n = this.step(tile, d);
		if(n >= 0 && colony.home[n] >= 0) return true;
	}
	return false;
};

//Finds out where a passage goes on, once its next tile is dug. False: it ends.
Sim.prototype.advance = function(colony, face){
	var sim = this;
	if(face.plan){
		if(face.plan.some(function(tile){ return sim.terrain[tile] === DIRT; }))
			return true;
		colony.rooms.forEach(function(room){
			if(room.at === face.at) room.done = true;
		});
		colony.restock = this.fields_stale = true;
		return false;
	}
	if(this.terrain[face.at] !== TUNNEL || colony.home[face.at] < 0)
		return false;
	if(this.terrain[face.next] === DIRT)
		return true;
	if(face.room > 0)
		return this.widen(face);
	face.at = face.next;
	face.age++;
	var a = (face.dir + 1) % 8, b = (face.dir + 7) % 8;
	var ways = this.random() * (LIKELY[a] + LIKELY[b]) < LIKELY[a] ? [a, b] : [b, a];
	ways = ways.filter(function(dir){ return LIKELY[dir]; });
	if(--face.left < 0){
		var luck = this.random();
		if(luck > 0.6){
			//the end, sometimes a little wider
			face.room = luck > 0.85 ? 2 + this.pick(3) : 0;
			return this.widen(face);
		}
		face.left = 2 + this.pick(6);
	} else {
		ways.unshift(face.dir);
	}
	for(var i = 0; i < ways.length; i++){
		var n = beside(face.at, ways[i]);
		//now and then two passages meet
		if(!this.planned(colony, n) && (this.roomFor(n, face.at, face.age, 2) || this.diggable(n) && yOf(n) > H + 2 && this.random() < 0.08)){
			face.dir = ways[i];
			face.next = n;
			return true;
		}
	}
	return false;
};

//is this where a room is going to be?
Sim.prototype.planned = function(colony, n){
	return colony.faces.some(function(face){
		return face.plan && face.plan.some(function(tile){ return apart(tile, n) <= 1; });
	});
};

//one more tile for the space around face.at
Sim.prototype.widen = function(face){
	if(face.room-- <= 0)
		return false;
	for(var d = 0, from = this.pick(8); d < 8; d++){
		var n = beside(face.at, (from + d) % 8);
		if(this.diggable(n) && yOf(n) > H + 2){
			face.next = n;
			return true;
		}
	}
	return false;
};

//Can n be dug from the tile at, with solid earth left around it? age: how far
//this passage is from the one it began at.
Sim.prototype.roomFor = function(n, at, age, gap){
	if(!this.diggable(n) || yOf(n) < H + 3)
		return false;
	if(age < 2) gap = age;
	var close = 0;
	for(var dy = -2; dy <= 2; dy++)
		for(var dx = -2; dx <= 2; dx++){
			var x = xOf(n) + dx, y = yOf(n) + dy, i = y * W + x, far = Math.max(Math.abs(dx), Math.abs(dy));
			if(!inside(x, y) || !under(i) || this.terrain[i] !== TUNNEL) continue;
			if(far === 1) close++;
			if(far <= gap && apart(i, at) > 1) return false;
		}
	return close <= 3;
};

//the tiles of a nest that can be reached, without the way in
Sim.prototype.openTiles = function(colony){
	var open = [], first = LAYER + 2 * W + colony.side * W / 2;
	for(var y = 0; y < H - 2; y++)
		for(var x = 0; x < W / 2; x++){
			var i = first + y * W + x;
			if(this.terrain[i] === TUNNEL && colony.home[i] >= 0) open.push(i);
		}
	return open;
};

Sim.prototype.likely = function(){
	var total = 0, dir;
	LIKELY.forEach(function(n){ total += n; });
	var luck = this.pick(total);
	for(dir = 0; luck >= LIKELY[dir]; dir++) luck -= LIKELY[dir];
	return dir;
};

//Looks for a good place for a room, and for the passage that leads there.
Sim.prototype.planRoom = function(colony, kind){
	var open = this.openTiles(colony), want = ROOMS[kind], sim = this;
	for(var tries = 0; open.length && tries < 500; tries++){
		var start = open[this.pick(open.length)], dir = this.likely(), gap = tries < 300 ? 2 : 1, plan = [];
		var bend = 2 + this.pick(4), steps = bend + this.pick(4), turn = (dir + [0, 1, 7][this.pick(3)]) % 8;
		var n = start, before = start, fits = steps > 2;
		//far from the way in, unless there is no such place
		if(tries < 400 && colony.exit[start] >= 0 && colony.exit[start] + steps < want.steps) continue;
		for(var age = 0; age < steps && fits; age++){
			if(age === bend) dir = LIKELY[turn] ? turn : dir;
			before = n;
			n = beside(n, dir);
			fits = this.roomFor(n, before, age, gap);
			plan.push(n);
		}
		if(!fits) continue;
		var middle = beside(n, dir), row = yOf(middle) - H;
		//with no space left above the floods, food can go below
		if(row < want.from || row > (kind === 'food' && tries > 400 ? H - 3 : want.to)) continue;
		var tiles = shape(kind, middle, this.pick(2) ? 1 : -1);
		if(!tiles.every(function(tile){ return sim.diggable(tile); })) continue;
		//solid earth around it
		var near = 0;
		for(var dy = -2; dy <= 2; dy++)
			for(var dx = -4; dx <= 4; dx++)
				if(xOf(middle) % (W / 2) + dx >= 0 && xOf(middle) % (W / 2) + dx < W / 2 && yOf(middle) + dy < 2 * H && this.terrain[middle + dy * W + dx] === TUNNEL) near++;
		if(near > (gap > 1 ? 0 : 2)) continue;
		tiles.slice().sort(function(a, b){ return apart(a, n) - apart(b, n); }).forEach(function(tile){
			if(plan.indexOf(tile) < 0) plan.push(tile);
		});
		colony.rooms.push({kind: kind, at: middle, tiles: tiles, done: false});
		colony.faces.push({at: middle, plan: plan});
		return true;
	}
	return false;
};

//a new passage that starts somewhere in the nest
Sim.prototype.newFace = function(colony){
	var open = this.openTiles(colony);
	if(!open.length)
		return null;
	for(var tries = 0; tries < 120; tries++){
		//less earth in between when the nest gets full
		var at = open[this.pick(open.length)], dir = this.likely(), gap = tries < 80 ? 2 : 1, n = at, before = at, fits = true;
		for(var age = 0; age < 3 && fits; age++){
			before = n;
			n = beside(n, dir);
			fits = this.roomFor(n, before, age, gap) && !this.planned(colony, n);
		}
		if(fits)
			return {at: at, dir: dir, next: beside(at, dir), left: 3 + this.pick(7), age: 0, room: 0};
	}
	return null;
};

Sim.prototype.aimDig = function(ant, target){
	for(var d = 0; d < 8; d++){
		var n = this.step(target, d), path = n >= 0 ? this.findPath(ant.at, n) : null;
		if(path){
			ant.target = target;
			ant.path = path;
			return;
		}
	}
};

})(typeof module !== 'undefined' && module.exports ? require('./Sim.js') : window.Sim);
