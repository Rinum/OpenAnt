//Tests for the rules of the game. usage: node test/sim.js [part of a name]
//With a number and a total, such as 1/2, only that share of the tests runs.
var assert = require('assert');
var Sim = require('../js/Game/Sim.js');
var Yard = require('../js/Game/Yard.js');
var Ahead = require('../js/Game/Ahead.js').Ahead;
var Net = require('../js/Game/Net.js').Net;
var W = Sim.W, H = Sim.H, LAYER = Sim.LAYER;

var tests = {}, only = process.argv[2];

function game(options){
	options = options || {};
	var sim = new Sim({seed: options.seed || 7, experiment: options.experiment !== false, level: options.level});
	if(options.alone !== true)
		sim.addPlayer('me', Sim.BLACK);
	return sim;
}
function run(sim, ticks, until){
	for(var i = 0; i < ticks && !(until && until()); i++) sim.tick();
	return i;
}
function order(sim, type, tile, who){
	sim.command(who || 'me', {type: type, x: tile % W, y: Math.floor(tile / W)});
}
//leaves only the queens and the yellow ants
function alone(sim){
	sim.ants = sim.ants.filter(function(a){ return a.player !== null || a.kind === Sim.QUEEN; });
	sim.indexAnts();
}
//a surface without rocks or food
function flat(sim){
	for(var i = 0; i < LAYER; i++){
		sim.clearFood(i);
		sim.terrain[i] = 0;
	}
	sim.fields_stale = true;
	sim.tick();
}
//things that must hold at every moment of every game
function check(sim){
	var stored = [0, 0], surface = 0, tunnels = [0, 0], i;
	for(i = 0; i < LAYER * 2; i++){
		var side = i % W < W / 2 ? 0 : 1;
		if(sim.food[i]){
			assert(sim.passable(i), 'food inside something solid');
			assert(sim.food[i] <= Sim.FULL, 'too much food on one tile');
			if(i >= LAYER) stored[side] += sim.food[i]; else surface += sim.food[i];
		}
		if(i >= LAYER && sim.terrain[i] === 1) tunnels[side]++;
		if(sim.link[i] >= 0) assert.strictEqual(sim.link[sim.link[i]], i);
	}
	assert.strictEqual(surface, sim.surface_food);
	assert(sim.water >= 0 && sim.water < H);
	sim.bugs.forEach(function(b){ assert(b.at < LAYER && sim.passable(b.at) && b.hp > 0); });
	var ids = {}, queens = [0, 0];
	sim.ants.forEach(function(a){
		assert(!ids[a.id], 'two ants with one id');
		ids[a.id] = true;
		assert(sim.passable(a.at), 'ant inside something solid');
		assert(a.next < 0 || sim.passable(a.next));
		assert(a.hp > 0 && isFinite(a.hp));
		if(a.kind === Sim.QUEEN) queens[a.side]++;
	});
	for(var s = 0; s < 2; s++){
		assert.strictEqual(stored[s], sim.colonies[s].stored);
		assert.strictEqual(tunnels[s], sim.colonies[s].tunnels);
		assert(sim.count(s) <= Sim.MAX_ANTS);
		assert(sim.colonies[s].health >= 0 && sim.colonies[s].health <= 100);
		if(!sim.over) assert.strictEqual(queens[s], sim.colonies[s].queen ? 1 : 0);
		if(sim.colonies[s].queen && !sim.over) assert(sim.ants.indexOf(sim.colonies[s].queen) >= 0);
	}
}

tests['whole games keep to the rules and end'] = function(){
	for(var seed = 20; seed < 23; seed++){
		var sim = game({seed: seed, alone: true, experiment: false});
		run(sim, 60 * 60 * Sim.TPS, function(){
			if(sim.now % 100 === 0) check(sim);
			return sim.over;
		});
		assert(sim.over, 'no winner after an hour');
		assert(sim.winner === 0 || sim.winner === 1);
		var end = sim.now;
		sim.tick();
		assert.strictEqual(sim.now, end);
	}
};

tests['a double click on food that is gone digs no entrance'] = function(){
	var sim = game(), entrances = sim.entrances.length;
	flat(sim);
	alone(sim);
	var me = sim.players.me.ant, tile = sim.entrances[0].top + 5;
	me.at = sim.entrances[0].top;
	sim.putFood(tile);
	order(sim, 'act', tile);
	sim.takeFood(tile);
	run(sim, 200);
	assert.strictEqual(me.at, tile);
	assert.strictEqual(sim.entrances.length, entrances);
	//nor does one on empty ground, which is how people walk
	order(sim, 'act', tile + 1);
	run(sim, 100);
	assert.strictEqual(me.at, tile + 1);
	assert.strictEqual(sim.entrances.length, entrances);
	//the button does
	sim.command('me', {type: 'dig'});
	run(sim, 5);
	assert.strictEqual(sim.entrances.length, entrances + 1);
};

tests['exit and enter lead through the closest entrance, whatever the ant carries'] = function(){
	[0, 1].forEach(function(side){
		['nothing', 'food', 'rock'].forEach(function(load){
			var sim = new Sim({seed: 4});
			sim.runEvent = function(){};
			sim.addPlayer('me', side);
			var me = sim.players.me.ant, entrances = sim.entrances.length;
			me.at = sim.colonies[side].queen.at;
			me.food = load === 'food';
			me.holds = load === 'rock' ? 'rock' : null;
			function outside(){ return me.at < H * W; }
			sim.command('me', {type: 'act', through: true});
			run(sim, 600, outside);
			assert(outside(), 'still in the nest with ' + load);
			run(sim, 20);
			assert(outside(), 'went back in');
			assert(me.food === (load === 'food') && !!me.holds === (load === 'rock'), 'lost what it carried');
			//home from somewhere else, not into the other nest
			me.at = sim.nearestOpen(16 * W + 32);
			me.next = -1;
			sim.command('me', {type: 'act', through: true});
			run(sim, 1500, function(){ return !outside(); });
			assert(!outside() && (me.at % W < W / 2 ? 0 : 1) === side, 'not home with ' + load);
			//out of the other nest again
			me.at = sim.entrances[1 - side].bottom;
			me.next = -1;
			sim.command('me', {type: 'act', through: true});
			run(sim, 100, outside);
			assert(outside(), 'stuck in the other nest');
			assert.strictEqual(sim.entrances.length, entrances);
		});
	});
};

tests['digging up through the top of the nest makes a new entrance'] = function(){
	[0, 1].forEach(function(side){
		var sim = game({alone: true});
		sim.addPlayer('me', side);
		var main = sim.entrances[side], column = main.bottom % W + (side ? -6 : 6), tile = H * W + column;
		order(sim, 'act', tile);
		run(sim, 3000, function(){ return sim.entrances.length > 2; });
		assert.strictEqual(sim.entrances.length, 3);
		var e = sim.entrances[2];
		assert.strictEqual(e.side, side);
		assert.strictEqual(e.bottom, tile);
		assert.strictEqual(sim.columnFor(side, e.top % W), column);
		assert(e.top < LAYER);
		sim.tick();
		assert(sim.colonies[side].home[e.top] > 0);		//it leads to the queen
		//and the ant goes straight out
		run(sim, 200, function(){ return sim.players.me.ant.at === e.top; });
		assert.strictEqual(sim.players.me.ant.at, e.top);
		check(sim);
		//not out of the other nest
		order(sim, 'act', H * W + (side ? 12 : 44));
		run(sim, 100);
		assert.strictEqual(sim.entrances.length, 3);
	});
};

tests['the same seed gives the same game'] = function(){
	var a = game({seed: 5, experiment: false}), b = game({seed: 5, experiment: false});
	run(a, 3000); run(b, 3000);
	assert.deepStrictEqual(a.snapshot('me'), b.snapshot('me'));
};

tests['the yellow ant walks out of the nest, around rocks'] = function(){
	var sim = game(), p = sim.players.me.ant, target = -1;
	for(var i = 5 * W + 20; target < 0; i++) if(sim.passable(i)) target = i;
	order(sim, 'move', target);
	run(sim, 1500, function(){ return p.at === target; });
	assert.strictEqual(p.at, target);
	assert(p.energy < 100);
	check(sim);
};

tests['clicking on a rock goes next to it'] = function(){
	var sim = game(), p = sim.players.me.ant, rock = -1;
	for(var i = 8 * W + 10; rock < 0; i++) if(!sim.passable(i)) rock = i;
	order(sim, 'move', rock);
	run(sim, 1500, function(){ return !p.path && p.next < 0; });
	assert(p.at < LAYER);
	assert(Math.abs(p.at % W - rock % W) <= 2 && Math.abs(Math.floor(p.at / W) - Math.floor(rock / W)) <= 2);
};

tests['food is picked up, carried home and put down'] = function(){
	var sim = game(), c = sim.colonies[0], p = sim.players.me.ant;
	alone(sim); flat(sim);
	var food = 10 * W + 10;
	sim.putFood(food);
	order(sim, 'act', food);
	run(sim, 1500, function(){ return p.food; });
	assert(p.food && !sim.food[food]);
	var spot = c.queen.at;
	sim.takeFood(spot);
	order(sim, 'act', spot);
	run(sim, 1500, function(){ return !p.food; });
	assert(sim.food[spot]);
	assert(c.trail.some(function(v){ return v > 0; }), 'no scent trail');
	check(sim);
};

tests['a hungry yellow ant eats instead'] = function(){
	var sim = game(), p = sim.players.me.ant, food = 10 * W + 10;
	alone(sim); flat(sim);
	sim.putFood(food);
	p.energy = 40;
	order(sim, 'act', food);
	run(sim, 1500, function(){ return !sim.food[food]; });
	assert(!p.food && p.energy > 50);
};

tests['double-clicking dirt digs a tunnel to it'] = function(){
	var sim = game(), c = sim.colonies[0], p = sim.players.me.ant, before = c.tunnels, dirt = c.queen.at + 8;
	assert(sim.diggable(dirt));
	order(sim, 'act', dirt);
	run(sim, 600, function(){ return p.at === dirt; });
	assert.strictEqual(p.at, dirt);
	assert(c.tunnels > before);
	check(sim);
};

tests['a new entrance is dug, and diggers join it to the nest'] = function(){
	var sim = game(), c = sim.colonies[0], spot = 25 * W + 24, bottom = H * W + 12;
	flat(sim);
	sim.command('me', {type: 'behavior', forage: 0, dig: 100, nurse: 0});
	order(sim, 'move', spot);
	run(sim, 2000, function(){ return sim.players.me.ant.at === spot; });
	sim.command('me', {type: 'dig'});
	run(sim, 5);
	assert.strictEqual(sim.entrances.length, 3);
	assert.strictEqual(sim.link[spot], bottom);
	run(sim, 90 * Sim.TPS, function(){ return c.home[bottom] >= 0; });
	assert(c.home[bottom] >= 0, 'never joined');
	check(sim);
};

tests['no entrance next to another'] = function(){
	var sim = game();
	flat(sim);
	order(sim, 'move', sim.entrances[0].top + 2);
	run(sim, 600);
	assert.strictEqual(sim.players.me.ant.at, sim.entrances[0].top + 2);
	sim.command('me', {type: 'dig'});
	run(sim, 5);
	assert.strictEqual(sim.entrances.length, 2);
};

tests['double-clicking an entrance goes through it'] = function(){
	var sim = game(), p = sim.players.me.ant, e = sim.entrances[0];
	order(sim, 'move', e.top - W);
	run(sim, 1000, function(){ return p.at === e.top - W; });
	order(sim, 'act', e.top);
	run(sim, 100);
	assert.strictEqual(p.at, e.bottom);
};

tests['foragers bring food home by themselves'] = function(){
	var sim = game({alone: true}), c = sim.colonies[0];
	flat(sim);
	c.behavior = {forage: 100, dig: 0, nurse: 0};
	for(var i = 0; i < 9; i++) sim.putFood((12 + Math.floor(i / 3)) * W + 19 + i % 3);
	run(sim, 3 * 60 * Sim.TPS, function(){ return sim.surface_food === 0; });
	assert.strictEqual(sim.surface_food, 0);
	check(sim);
};

tests['jobs follow the behavior control'] = function(){
	var sim = game();
	function jobs(){
		var n = {forage: 0, dig: 0, nurse: 0};
		sim.ants.forEach(function(a){ if(a.side === 0 && a.kind === Sim.WORKER && a.player === null) n[a.job]++; });
		return n;
	}
	sim.command('me', {type: 'behavior', forage: 1, dig: 1, nurse: 2});
	run(sim, 30);
	assert.deepStrictEqual(jobs(), {forage: 2, dig: 2, nurse: 4});
	sim.command('me', {type: 'behavior', forage: 0, dig: 0, nurse: 5});
	run(sim, 30);
	assert.deepStrictEqual(jobs(), {forage: 0, dig: 0, nurse: 8});
};

tests['the second triangle decides what hatches'] = function(){
	[0, 100].forEach(function(percent){
		var sim = game(), before = sim.count(0, Sim.SOLDIER);
		sim.colonies[0].brood = [];
		sim.command('me', {type: 'caste', worker: 100 - percent, soldier: percent, breeder: 0});
		run(sim, 100 * Sim.TPS);
		var hatched = sim.count(0) - 10;
		assert(hatched > 2, 'only ' + hatched + ' hatched');
		assert.strictEqual(sim.count(0, Sim.SOLDIER) - before, percent ? hatched : 0);
	});
};

tests['recruits follow and are released'] = function(){
	var sim = game();
	flat(sim);
	sim.command('me', {type: 'recruit', count: 5});
	var band = sim.ants.filter(function(a){ return a.leader === 'me'; });
	assert.strictEqual(band.length, 5);
	order(sim, 'move', 8 * W + 20);
	run(sim, 1200);
	band.forEach(function(a){
		assert(a.at < LAYER && Math.abs(a.at % W - 20) < 5 && Math.abs(Math.floor(a.at / W) - 8) < 5);
	});
	sim.command('me', {type: 'release'});
	assert(!sim.ants.some(function(a){ return a.leader === 'me'; }));
};

tests['exchange turns the yellow ant into a soldier'] = function(){
	var sim = game(), p = sim.players.me.ant;
	var soldier = sim.ants.filter(function(a){ return a.side === 0 && a.kind === Sim.SOLDIER; })[0], spot = soldier.at;
	sim.command('me', {type: 'exchange', id: soldier.id});
	assert.strictEqual(p.kind, Sim.SOLDIER);
	assert.strictEqual(p.at, spot);
	assert.strictEqual(soldier.kind, Sim.WORKER);
	var enemy = sim.ants.filter(function(a){ return a.side === 1 && a.kind === Sim.WORKER; })[0];
	sim.command('me', {type: 'exchange', id: enemy.id});
	assert.strictEqual(p.kind, Sim.SOLDIER);
	check(sim);
};

tests['the yellow ant comes back after dying'] = function(){
	var sim = game(), c = sim.colonies[0];
	sim.players.me.ant.hp = 0;
	sim.bury();
	assert.strictEqual(sim.players.me.ant, null);
	assert.strictEqual(sim.snapshot('me').you, null);
	order(sim, 'move', 0);
	run(sim, 4 * Sim.TPS);
	assert(sim.players.me.ant && c.home[sim.players.me.ant.at] <= 2);
};

tests['a band can storm the other nest and win'] = function(){
	var sim = game({experiment: false}), c = sim.colonies[0], n;
	for(n = 0; n < 45; n++) sim.addAnt(0, Sim.SOLDIER, c.queen.at);
	for(n = 0; n < 2; n++) sim.command('me', {type: 'recruit', count: 20});
	sim.command('me', {type: 'attack'});
	run(sim, 4 * 60 * Sim.TPS, function(){ return sim.over; });
	assert(sim.over && sim.winner === 0);
	assert.strictEqual(sim.snapshot('me').colonies[1].queen, 0);
};

tests['the spider hunts, and leaves food when it dies'] = function(){
	var sim = game({alone: true});
	flat(sim);
	sim.addSpider(16 * W + 16);
	run(sim, 90 * Sim.TPS, function(){ return !sim.spider || sim.spider.rest > 0; });
	assert(!sim.spider || sim.spider.rest > 0, 'the spider caught nobody');
	flat(sim);
	if(!sim.spider) sim.addSpider(16 * W + 16);
	sim.spider.hp = 0;
	sim.bury();
	assert(!sim.spider && sim.surface_food > 3);
	check(sim);
};

tests['a nest without food starves'] = function(){
	var sim = game({alone: true}), c = sim.colonies[0];
	flat(sim);
	for(var i = LAYER; i < LAYER * 2; i++) sim.takeFood(i);
	c.health = 6;
	run(sim, 60 * 60 * Sim.TPS, function(){ return sim.over; });
	assert(sim.over);
};

tests['players come and go, and the teams stay even'] = function(){
	var sim = game({alone: true, experiment: false}), n = sim.ants.length;
	['a', 'b', 'c', 'd', 'e'].forEach(function(id){ sim.addPlayer(id, undefined, id); });
	assert.deepStrictEqual(sim.playersOf(0).map(function(p){ return p.id; }), ['a', 'c', 'e']);
	assert.deepStrictEqual(sim.playersOf(1).map(function(p){ return p.id; }), ['b', 'd']);
	assert.strictEqual(sim.ants.length, n + 5);
	run(sim, 200); check(sim);
	sim.command('a', {type: 'recruit', count: 3});
	sim.command('c', {type: 'recruit', count: 3});
	assert.strictEqual(sim.snapshot('a').you.followers, 3);
	sim.removePlayer('a');
	assert(!sim.ants.some(function(a){ return a.leader === 'a' || a.player === 'a'; }));
	assert.strictEqual(sim.snapshot('c').you.followers, 3);
	sim.removePlayer('b'); sim.removePlayer('d'); sim.removePlayer('nobody');
	sim.command('a', {type: 'move', x: 1, y: 1});
	run(sim, 200); check(sim);
	sim.addPlayer('f');
	assert.strictEqual(sim.players.f.side, 1);
	run(sim, 200); check(sim);
};

tests['a side without players is run by the computer'] = function(){
	var sim = game({experiment: false}), you = sim.colonies[1].behavior;
	sim.command('me', {type: 'behavior', forage: 1, dig: 1, nurse: 2});
	var me = sim.colonies[0].behavior;
	run(sim, 6 * Sim.TPS);
	assert.strictEqual(sim.colonies[0].behavior, me);
	assert.notStrictEqual(sim.colonies[1].behavior, you);
	sim.removePlayer('me');
	run(sim, 6 * Sim.TPS);
	assert.notStrictEqual(sim.colonies[0].behavior, me);
};

tests['release calls a raid back'] = function(){
	var sim = game();
	sim.command('me', {type: 'recruit', count: 5});
	sim.command('me', {type: 'attack'});
	assert.strictEqual(sim.snapshot('me').you.raiders, 5);
	run(sim, 300);
	sim.command('me', {type: 'release'});
	assert(!sim.ants.some(function(a){ return a.raiding || a.leader !== null; }));
};

tests['a saved game goes on as before'] = function(){
	var sim = game({experiment: false});
	sim.addPlayer('you', 1, 'You');
	run(sim, 2500);
	sim.command('me', {type: 'recruit', count: 4});
	order(sim, 'move', 12 * W + 20);
	run(sim, 50);
	var data = JSON.parse(JSON.stringify(sim.save())), copy = Sim.load(data);
	check(copy);
	var a = sim.snapshot('me'), b = copy.snapshot('me');
	['ants', 'brood', 'spider', 'bugs', 'event', 'water', 'colonies', 'players', 'behavior', 'caste', 'auto', 'terrain', 'food', 'entrances', 'tick'].forEach(function(key){
		//who fights at this moment is found out anew every tick
		function calm(list){ return key !== 'ants' ? list : list.map(function(n, i){ return i % 2 ? n % 2147483648 : n; }); }
		assert.deepStrictEqual(calm(b[key]), calm(a[key]), key);
	});
	assert(b.version.map !== a.version.map && b.version.food !== a.version.food);
	assert.strictEqual(copy.snapshot('you').side, 1);
	order(copy, 'move', 12 * W + 22);
	run(copy, 3000, function(){
		if(copy.now % 100 === 0) check(copy);
		return copy.over;
	});
	//games over also survive
	sim.colonies[1].queen.hp = 0; sim.bury();
	assert.strictEqual(sim.winner, 0);
	assert.strictEqual(sim.save().winner, 0);
};

tests['ants are packed and unpacked'] = function(){
	var sim = game({experiment: false});
	run(sim, 3000);
	sim.command('me', {type: 'recruit', count: 2});
	var ants = Sim.unpack(sim.snapshot('me').ants);
	assert.strictEqual(ants.length, sim.ants.length);
	ants.forEach(function(a, i){
		var b = sim.ants[i];
		assert.strictEqual(a.id, b.id); assert.strictEqual(a.side, b.side); assert.strictEqual(a.kind, b.kind);
		assert.strictEqual(a.food, b.food); assert.strictEqual(a.dir, b.dir); assert.strictEqual(a.fighting, b.fighting);
		assert(Math.abs(a.x - b.at % W * 32) <= 32 && Math.abs(a.y - Math.floor(b.at / W) * 32) <= 32);
	});
	assert.strictEqual(ants.filter(function(a){ return a.role === 1; }).length, 1);
	assert.strictEqual(ants.filter(function(a){ return a.role === 2; }).length, 2);
};

tests['a full game stays small enough to send'] = function(){
	var sim = game(), i;
	for(i = 0; i < 7; i++) sim.addPlayer('p' + i, undefined, 'A long name here');
	for(i = 0; i < 88; i++){ sim.addAnt(0, 1, sim.colonies[0].queen.at); sim.addAnt(1, 1, sim.colonies[1].queen.at); }
	sim.tick();
	var a = sim.snapshot('me'), size = JSON.stringify(sim.snapshot('me', a.version)).length;
	assert(size < 6000, size + ' bytes');
	assert(JSON.stringify(sim.save()).length < 120000, JSON.stringify(sim.save()).length + ' bytes saved');
};

tests['nonsense commands do nothing'] = function(){
	var sim = game({experiment: false});
	var bad = [undefined, null, 5, 'x', {}, {type: 'move'}, {type: 'move', x: -1, y: 3}, {type: 'move', x: 1e9, y: 1e9},
		{type: 'act', x: 'a', y: {}}, {type: 'move', x: NaN, y: 1}, {type: 'behavior'},
		{type: 'behavior', forage: -1, dig: 0, nurse: 0}, {type: 'behavior', forage: Infinity, dig: 0, nurse: 0},
		{type: 'behavior', forage: 0, dig: 0, nurse: 0}, {type: 'caste', worker: 'many'}, {type: 'caste', worker: 0, soldier: 0, breeder: 0}, {type: 'eat', x: {}}, {type: 'alarm'}, {type: 'look', id: {}}, {type: 'auto', what: 'x'}, {type: 'act', x: 5, y: 5, ant: '__proto__'}, {type: 'place', what: 'rain', x: 1, y: 1}, {type: 'recruit', count: -5},
		{type: 'exchange', id: 'me'}, {type: '__proto__'}, {type: 'place', what: 'spider', x: 5, y: 5}];
	bad.forEach(function(c){
		['me', 'nobody', '__proto__', undefined, 0].forEach(function(id){ sim.command(id, c); });
		sim.tick();
	});
	assert(!sim.spider);
	var b = sim.colonies[0].behavior;
	assert(Math.abs(b.forage + b.dig + b.nurse - 100) < 1e-6);
	check(sim);
};

tests['the experiment tools work'] = function(){
	var sim = game();
	flat(sim);
	var n = sim.ants.length;
	function place(what, x, y){ sim.command('me', {type: 'place', what: what, x: x, y: y}); }
	place('food', 5, 5); assert(sim.food[5 * W + 5]);
	place('rock', 6, 5); assert(!sim.passable(5 * W + 6));
	place('clear', 6, 5); assert(sim.passable(5 * W + 6));
	place('black', 7, 5); place('red', 8, 5); assert.strictEqual(sim.ants.length, n + 2);
	place('spider', 9, 9); assert(sim.spider);
	place('rock', 12, 16); assert(sim.passable(16 * W + 12), 'a rock on an entrance');
	run(sim, 50); check(sim);
};

tests['a snapshot leaves out what did not change'] = function(){
	var sim = game(), spot = sim.entrances[0].top - W;
	var a = sim.snapshot('me');
	assert(a.terrain.length === LAYER * 2 && a.food && a.entrances);
	var b = sim.snapshot('me', a.version);
	assert(!b.terrain && !b.food);
	sim.putFood(spot) || sim.takeFood(spot);
	assert(sim.snapshot('me', a.version).food);
	assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), a);
};

//puts n ants of a side around a tile
function band(sim, n, side, kind, tile, leader){
	var out = [];
	for(var i = 0; i < n; i++){
		var ant = sim.addAnt(side, kind, sim.nearestOpen(tile + [0, 1, -1, W, -W, W + 1, W - 1, 1 - W, -1 - W][i % 9]));
		if(leader) ant.leader = leader;
		out.push(ant);
	}
	sim.indexAnts();
	return out;
}
//the yellow ant alone on flat ground at a tile, and nobody else around
function outside(tile){
	var sim = game(), me = sim.players.me.ant;
	alone(sim);
	flat(sim);
	me.at = tile;
	sim.indexAnts();
	return sim;
}

tests['another ant comes to feed the yellow ant when it is weaker than its mark'] = function(){
	var sim = game(), me = sim.players.me.ant, spot = 16 * W + 24;
	flat(sim);
	alone(sim);
	sim.runEvent = function(){};
	me.at = spot;
	var other = sim.addAnt(0, Sim.WORKER, spot + 8);
	me.energy = 50;
	run(sim, 200);
	assert.strictEqual(sim.snapshot('me').mark, Sim.MARK);
	assert.strictEqual(me.energy, 50, 'fed above the mark');
	sim.command('me', {type: 'mark', at: 60});
	assert.strictEqual(sim.snapshot('me').mark, 60);
	run(sim, 20 * Sim.TPS, function(){ return me.energy > 60; });
	assert.strictEqual(me.energy, 90);
	run(sim, 5);
	assert(!other.feeds);
	assert.strictEqual(Sim.load(sim.save()).players.me.mark, 60);
	['x', -5, 1e9, null].forEach(function(at){
		sim.command('me', {type: 'mark', at: at});
		assert(sim.players.me.mark >= 0 && sim.players.me.mark <= Sim.MOST_MARK);
	});
	check(sim);
};

tests['the health of a colony goes with what it has in store'] = function(){
	function health(pieces){
		var sim = game({alone: true}), c = sim.colonies[0], i;
		sim.runEvent = sim.think = function(){};
		run(sim, 90 * Sim.TPS, function(){
			for(i = LAYER; i < 2 * LAYER; i++) if(i % W < W / 2) sim.clearFood(i);
			for(i = 0; i < pieces; i++) sim.putFood(c.queen.at + i % 4 - 1);
			return false;
		});
		return c.health;
	}
	var full = health(14), little = health(2), none = health(0);
	assert(full > 95 && little < 95 && little > 50 && none < little, [full, little, none].join());
};

tests['no ants hang around in the nest without work'] = function(){
	var idle = 0, all = 0, inside = 0, soldiers = 0;
	[1, 2, 3].forEach(function(seed){
		var sim = new Sim({seed: seed});
		sim.addPlayer('me', 0);
		for(var i = 0; i < 7 * 60 * Sim.TPS && !sim.over; i++){
			sim.tick();
			if(sim.now < 2400 || sim.now % 100) continue;
			var c = sim.colonies[0], nurses = 0;
			sim.ants.forEach(function(ant){
				if(ant.side || ant.player !== null || ant.kind > Sim.SOLDIER) return;
				all++;
				if(ant.kind === Sim.SOLDIER){
					soldiers++;
					if(ant.at >= LAYER) inside++;
				} else if(ant.job === 'nurse'){
					nurses++;
				}
			});
			idle += Math.max(0, nurses - c.brood.length - 3);
		}
	});
	assert(idle < all * 0.02, 'nurses without young: ' + idle + ' of ' + all);
	assert(inside < soldiers * 0.55, 'soldiers inside: ' + inside + ' of ' + soldiers);
	//set by hand, the triangle is obeyed
	var hand = game();
	band(hand, 30, 0, Sim.WORKER, hand.colonies[0].queen.at);
	hand.command('me', {type: 'behavior', forage: 30, dig: 0, nurse: 70});
	run(hand, 3 * Sim.TPS);
	var those = hand.ants.filter(function(ant){ return !ant.side && ant.kind === Sim.WORKER && ant.player === null; });
	assert(Math.abs(those.filter(function(ant){ return ant.job === 'nurse'; }).length / those.length - 0.7) < 0.05);
	//everybody called inside: they stay there
	var home = game();
	home.runEvent = function(){};
	home.command('me', {type: 'behavior', forage: 0, dig: 50, nurse: 50});
	band(home, 10, 0, Sim.SOLDIER, home.colonies[0].queen.at);
	run(home, 60 * Sim.TPS);
	assert(home.ants.filter(function(ant){ return !ant.side && ant.player === null && ant.kind < 2 && ant.at < LAYER; }).length <= 8);
};

tests['food lies on heaps of up to four'] = function(){
	var sim = game(), me = sim.players.me.ant, tile = 5 * W + 5, n;
	flat(sim);
	alone(sim);
	for(n = 1; n <= Sim.FULL; n++){
		assert(sim.putFood(tile));
		assert.strictEqual(sim.food[tile], n);
		assert.strictEqual(sim.surface_food, n);
	}
	assert(!sim.putFood(tile), 'a fifth piece');
	assert.deepStrictEqual(Sim.piles(sim.snapshot('me').food).filter(function(pile){ return pile[0] === tile; }), [[tile, 4]]);
	assert.strictEqual(Sim.load(sim.save()).food[tile], 4);
	//they are taken one by one
	me.at = tile;
	me.energy = 100;
	order(sim, 'act', tile);
	run(sim, 40, function(){ return me.food; });
	assert(me.food && sim.food[tile] === 3);
	sim.clearFood(tile);
	assert.strictEqual(sim.surface_food, 0);
	//in the nest the yellow ant adds to a heap, until it is full
	var spot = sim.colonies[0].rooms[0].tiles.filter(function(i){ return sim.link[i] < 0 && i !== sim.colonies[0].queen.at; })[0];
	sim.clearFood(spot);
	for(n = 0; n < 3; n++) sim.putFood(spot);
	me.at = spot;
	order(sim, 'act', spot);
	run(sim, 40, function(){ return !me.food; });
	assert(!me.food && sim.food[spot] === 4);
	me.food = true;
	order(sim, 'act', spot);
	run(sim, 40);
	assert(me.food && sim.food[spot] === 4);
	check(sim);
};

tests['ants fill a heap in the store before they begin the next one'] = function(){
	for(var seed = 1; seed < 4; seed++){
		var sim = game({seed: seed, alone: true, experiment: false}), tiles = 0, pieces = 0;
		sim.runEvent = function(){};
		run(sim, 4 * 60 * Sim.TPS);
		for(var i = LAYER; i < 2 * LAYER; i++) if(sim.food[i]){ tiles++; pieces += sim.food[i]; }
		assert(pieces >= 1.5 * tiles, 'seed ' + seed + ': ' + pieces + ' pieces on ' + tiles + ' tiles');
	}
};

//They all turned around whenever a piece was eaten in the first chamber
tests['ants with food do not run to and fro between two stores'] = function(){
	for(var seed = 1; seed < 5; seed++){
		var yard = new Yard({seed: seed});
		yard.patches[12] = [40, 0];
		assert(yard.enter(12));
		var sim = yard.sim, colony = sim.colonies[0], i, busy = {}, left = 10;
		sim.runEvent = function(){};
		var first = colony.rooms.filter(function(room){ return room.kind === 'first'; })[0].tiles.slice(0, 4);
		assert(colony.rooms.some(function(room){ return room.kind === 'food' && room.done; }), 'no other store');
		for(i = LAYER; i < 2 * LAYER; i++) sim.clearFood(i);
		function refill(){ first.forEach(function(tile){ while(sim.food[tile] < Sim.FULL) sim.putFood(tile); }); }
		refill();
		sim.ants.forEach(function(ant){
			if(ant.kind !== Sim.WORKER || !left) return;
			left--;
			ant.at = sim.entrances[0].bottom;
			ant.next = -1;
			ant.food = busy[ant.id] = true;
		});
		sim.updateFields();
		for(var t = 0; t < 30 * Sim.TPS && Object.keys(busy).length; t++){
			//a place in the first chamber is there for two seconds, then it is taken
			if(t % 80 === 0) sim.takeFood(first[t / 80 % 4]);
			if(t % 80 === 40) refill();
			sim.tick();
			sim.ants.forEach(function(ant){ if(!ant.food) delete busy[ant.id]; });
		}
		assert.strictEqual(Object.keys(busy).length, 0, 'seed ' + seed + ': ' + Object.keys(busy).length + ' of 10 still carry their food after 30 seconds');
	}
};

tests['called ants put their food away before they follow'] = function(){
	var sim = game({experiment: false}), me = sim.players.me.ant, ant = sim.ants.filter(function(a){ return a.side === 0 && a.kind === Sim.WORKER && a.player === null; })[0];
	sim.runEvent = function(){};
	me.at = ant.at = sim.entrances[0].bottom;
	me.next = ant.next = -1;
	ant.food = true;
	sim.command('me', {type: 'recruit', count: 1});
	assert.strictEqual(ant.leader, 'me');
	run(sim, 20 * Sim.TPS, function(){ return !ant.food; });
	assert(!ant.food, 'keeps it');
	assert.strictEqual(ant.leader, 'me', 'does not follow any more');
};

tests['boulders are in the way, stay where they are and go as a whole'] = function(){
	var found = 0;
	for(var seed = 0; seed < 30; seed++){
		var sim = game({seed: seed}), i, dx, dy;
		for(i = 0; i < LAYER; i++){
			if(sim.terrain[i] !== Sim.BOULDER) continue;
			found++;
			var x = i % W, y = Math.floor(i / W), more = 0;
			assert(!sim.passable(i) && !sim.food[i] && sim.link[i] < 0);
			assert.strictEqual(sim.terrain[y * W + W - 1 - x], Sim.BOULDER, 'only on one side');
			for(dy = -1; dy <= 1; dy++) for(dx = -1; dx <= 1; dx++){
				var n = sim.terrain[i + dy * W + dx];
				assert(n === Sim.BOULDER || !Sim.isRock(n), 'a rock next to a boulder');
				if(n === Sim.BOULDER) more++;
			}
			assert(more >= 3, 'a boulder of one tile');
		}
	}
	assert(found > 30 * 20, found + ' tiles of boulders');
	assert(new Sim({seed: 3, house: true}).terrain.indexOf(Sim.BOULDER) < 0, 'a boulder in the house');

	sim = game();
	flat(sim);
	alone(sim);
	var me = sim.players.me.ant, at = 8 * W + 40;
	[0, 1, W, W + 1, W + 2, 2 * W + 2].forEach(function(n){ sim.terrain[at + n] = Sim.BOULDER; });
	sim.terrain[at + 6] = Sim.BOULDER;		//another one
	me.at = at - 1;
	order(sim, 'act', at);
	run(sim, 60);
	assert(!me.holds && sim.terrain[at] === Sim.BOULDER);
	assert(/boulder/.test(sim.snapshot('me').messages.map(function(m){ return m.text; }).join()));
	//around it, not through it
	order(sim, 'move', at + W + 3);
	run(sim, 400, function(){ check(sim); return me.at === at + W + 3; });
	assert.strictEqual(me.at, at + W + 3);
	assert.strictEqual(Sim.load(sim.save()).terrain[at + W + 2], Sim.BOULDER);
	order(sim, 'place', at);
	sim.command('me', {type: 'place', what: 'clear', x: at % W, y: Math.floor(at / W)});
	for(i = 0; i < LAYER; i++) assert.strictEqual(sim.terrain[i] === Sim.BOULDER, i === at + 6);
	sim.command('me', {type: 'place', what: 'boulder', x: 20, y: 24});
	assert(sim.terrain.filter(function(t){ return t === Sim.BOULDER; }).length >= 5);
	//on the very edge as well
	[[W - 1, H - 1], [0, H - 1], [W - 1, 0]].forEach(function(p){ sim.command('me', {type: 'place', what: 'boulder', x: p[0], y: p[1]}); });
	for(i = 0; i < 2 * LAYER; i++) assert(i < LAYER || sim.terrain[i] < 2);
	run(sim, 20);
	check(sim);
};

tests['plants, twigs and pebbles are in nobody\'s way'] = function(){
	var sim = new Sim({seed: 4}), kinds = {};
	for(var i = 0; i < LAYER; i++){
		kinds[sim.terrain[i]] = true;
		if(sim.terrain[i] < 9 || sim.terrain[i] > Sim.BOULDER) assert(sim.passable(i));
	}
	[Sim.TUFT, Sim.FERN, Sim.LEAVES, Sim.TWIG, Sim.PEBBLES, Sim.BARE].forEach(function(kind){ assert(kinds[kind], 'no ' + kind); });
	//and what a snapshot says is what there is
	sim.addPlayer('me', 0);
	assert.deepStrictEqual(Sim.terrainOf(sim.snapshot('me').terrain), Array.prototype.slice.call(sim.terrain));
};

tests['a worker beats a soldier now and then'] = function(){
	function wins(a, b){
		var won = 0, sim = game({alone: true}), spot = 5 * W + 30;
		flat(sim);
		sim.colonies[0].health = sim.colonies[1].health = 100;
		for(var n = 0; n < 400; n++){
			sim.ants = sim.ants.filter(function(ant){ return ant.kind === Sim.QUEEN; });
			var one = sim.addAnt(0, a, spot), two = sim.addAnt(1, b, spot + 1);
			sim.now = 0;
			while(one.hp > 0 && two.hp > 0){
				sim.now++;
				sim.indexAnts();
				sim.fight();
			}
			won += one.hp > 0 ? 1 : two.hp > 0 ? 0 : 0.5;
		}
		return won / 4;
	}
	//SimAnt: 20, 50, 70, 90 of 100
	var odds = [[Sim.WORKER, Sim.SOLDIER, 12, 32], [Sim.WORKER, Sim.WORKER, 40, 60], [Sim.WORKER, Sim.BREEDER, 52, 80], [Sim.SOLDIER, Sim.BREEDER, 85, 100]];
	odds.forEach(function(row){
		var part = wins(row[0], row[1]);
		assert(part >= row[2] && part <= row[3], row[0] + ' against ' + row[1] + ': ' + part);
	});
};

tests['every open place can be reached'] = function(){
	for(var seed = 0; seed < 60; seed++){
		var sim = new Sim({seed: seed});
		for(var i = 0; i < LAYER; i++)
			if(sim.passable(i)) assert(sim.colonies[0].home[i] >= 0 && sim.colonies[1].home[i] >= 0, 'seed ' + seed + ' tile ' + i);
	}
};

tests['nests are slanted passages with earth between them, not a grid'] = function(){
	for(var seed = 1; seed < 9; seed++){
		var sim = new Sim({seed: seed, campaign: true, black: 60, red: 60});
		[0, 1].forEach(function(side){
			var open = 0, straight = 0, slanted = 0, cave = 0;
			var rooms = [].concat.apply([], sim.colonies[side].rooms.map(function(room){ return room.tiles; }));
			for(var i = LAYER + 3 * W; i < 2 * LAYER - W; i++){
				if(!sim.terrain[i] || (i % W >= W / 2) !== (side === 1) || rooms.indexOf(i) >= 0) continue;
				open++;
				assert(sim.colonies[side].home[i] >= 0, 'cut off');
				var right = sim.terrain[i + 1], down = sim.terrain[i + W], both = sim.terrain[i + W + 1];
				if(right || down) straight++;
				//only touch at their corners
				if(both && !right && !down) slanted++;
				if(sim.terrain[i + W - 1] && !sim.terrain[i - 1] && !down) slanted++;
				if(right && down && both) cave++;
			}
			assert(slanted > open / 5, 'seed ' + seed + ': ' + slanted + ' of ' + open + ' slanted');
			assert(cave < open / 3, 'seed ' + seed + ': ' + cave + ' of ' + open + ' in caves');
			assert(open + rooms.length >= 80, 'only ' + open + ' and ' + rooms.length);
		});
	}
};

tests['foragers do not hang around one spot'] = function(){
	//every 20 seconds: how far has each forager outside come?
	var windows = 0, stuck = 0;
	for(var seed = 1; seed < 4; seed++){
		var sim = game({seed: seed, alone: true, experiment: false}), boxes = {};
		run(sim, 6 * 60 * Sim.TPS, function(){
			if(sim.now % Sim.TPS) return sim.over;
			sim.ants.forEach(function(a){
				if(a.kind !== Sim.WORKER || a.job !== 'forage' || a.at >= LAYER || a.food || a.fighting || a.raiding){
					delete boxes[a.id];
					return;
				}
				var b = boxes[a.id] = boxes[a.id] || [0, 99, -1, 99, -1], x = a.at % W, y = Math.floor(a.at / W);
				boxes[a.id] = [b[0] + 1, Math.min(b[1], x), Math.max(b[2], x), Math.min(b[3], y), Math.max(b[4], y)];
				if(b[0] < 20) return;
				windows++;
				if(b[2] - b[1] <= 5 && b[4] - b[3] <= 5) stuck++;
				delete boxes[a.id];
			});
			return sim.over;
		});
	}
	assert(windows > 100, windows + ' windows');
	assert(stuck <= windows * 0.02, stuck + ' of ' + windows + ' stuck');
};

tests['food behind rocks does not hold ants'] = function(){
	var sim = game({alone: true}), c = sim.colonies[0], spot = 16 * W + 20;
	flat(sim);
	c.behavior = {forage: 100, dig: 0, nurse: 0};
	c.auto_jobs = false;
	sim.putFood(spot);
	for(var d = 0; d < 8; d++) sim.terrain[spot + [1, -1, W, -W, W + 1, W - 1, 1 - W, -1 - W][d]] = 9;
	for(var i = 0; i < 6; i++) sim.putFood(16 * W + 25 + i);	//further on, in the open
	sim.fields_stale = true;
	run(sim, 3 * 60 * Sim.TPS, function(){ return sim.surface_food === 1; });
	assert.strictEqual(sim.surface_food, 1);
	assert(sim.food[spot]);
};

tests['the spider lives long among ants that go about their work'] = function(){
	var sim = game({alone: true, experiment: false, seed: 3});
	run(sim, 60 * Sim.TPS);
	assert(sim.spider);
	run(sim, 6 * 60 * Sim.TPS, function(){ return !sim.spider || sim.over; });
	assert(sim.spider, 'dead after ' + sim.now / Sim.TPS + ' s');
	assert(sim.colonies[0].stats.eaten + sim.colonies[1].stats.eaten > 4, 'it ate nobody');
	assert.strictEqual(sim.surface_food > 0, true);
};

tests['a few ants can not kill the spider, a big band can'] = function(){
	function battle(n, kind){
		var won = 0;
		for(var seed = 1; seed < 11; seed++){
			var sim = game({seed: seed, alone: true}), spot = 8 * W + 24;
			flat(sim);
			alone(sim);
			sim.addSpider(spot);
			sim.colonies[0].alarm.fill(200);
			band(sim, n, 0, kind, spot);
			run(sim, 60 * Sim.TPS, function(){ return !sim.spider || sim.count(0) === 0; });
			if(!sim.spider) won++;
		}
		return won;
	}
	var few = battle(4, Sim.WORKER), ten = battle(10, Sim.WORKER), many = battle(20, Sim.WORKER), soldiers = battle(10, Sim.SOLDIER);
	assert.strictEqual(few, 0);
	assert(ten <= 8, 'ten workers won ' + ten + ' of 10');
	assert(many >= 8, 'twenty workers won ' + many + ' of 10');
	assert(soldiers >= 8, 'ten soldiers won ' + soldiers + ' of 10');
};

tests['the yellow ant can eat the food it carries'] = function(){
	var sim = outside(10 * W + 20), me = sim.players.me.ant;
	me.food = true;
	me.energy = 60;
	sim.command('me', {type: 'eat'});
	assert(!me.food && me.energy === 100);
	//a double click on itself does the same
	me.food = true;
	me.energy = 30;
	sim.command('me', {type: 'act', x: 20, y: 10, ant: me.id});
	assert(!me.food && me.energy === 70);
	//also when it stands on another piece
	me.food = true;
	me.energy = 30;
	sim.putFood(me.at);
	sim.command('me', {type: 'act', x: 20, y: 10, ant: me.id});
	assert(!me.food && me.energy === 70 && sim.food[me.at]);
	sim.takeFood(me.at);
	//by itself before it starves
	me.food = true;
	me.energy = 10;
	run(sim, 2);
	assert(!me.food && me.energy > 45);
	//not when it is full
	me.food = true;
	me.energy = 100;
	sim.command('me', {type: 'eat'});
	assert(me.food);
	//food on the ground, with the button
	me.food = false;
	me.energy = 50;
	sim.putFood(me.at);
	sim.command('me', {type: 'eat'});
	assert(!sim.food[me.at] && me.energy === 90);
};

tests['in the nest, food is put down unless the ant is hungry'] = function(){
	var sim = game(), me = sim.players.me.ant, spot = me.at;
	alone(sim);
	sim.takeFood(spot);
	me.food = true;
	sim.command('me', {type: 'act', x: spot % W, y: Math.floor(spot / W), ant: me.id});
	run(sim, 5);
	assert(sim.food[spot] && !me.food);
};

tests['another ant feeds the yellow ant'] = function(){
	var sim = outside(10 * W + 20), me = sim.players.me.ant, stored = sim.colonies[0].stored;
	me.energy = 40;
	sim.command('me', {type: 'eat'});
	assert.strictEqual(me.energy, 40);
	var friend = band(sim, 1, 0, Sim.WORKER, me.at + 3)[0];
	sim.command('me', {type: 'act', x: friend.at % W, y: 10, ant: friend.id});
	run(sim, 200, function(){ return me.energy > 60; });
	assert(me.energy > 60);
	assert.strictEqual(sim.colonies[0].stored, stored - 1);
};

tests['a caterpillar turns into food when enough ants surround it'] = function(){
	var sim = outside(20 * W + 20), spot = 10 * W + 20;
	var bug = sim.addBug(Sim.CATERPILLAR, spot);
	bug.next = -1;
	band(sim, 2, 0, Sim.WORKER, spot).forEach(function(a){ a.leader = 'nobody'; });
	run(sim, 10 * Sim.TPS);
	assert.strictEqual(sim.bugs.length, 1);
	assert.strictEqual(sim.count(0), 2);		//it does not bite
	band(sim, 8, 0, Sim.WORKER, bug.at);
	run(sim, 30 * Sim.TPS, function(){ return !sim.bugs.length; });
	assert(!sim.bugs.length && sim.surface_food >= 8, sim.surface_food + ' food');
	check(sim);
};

tests['the yellow ant and its band hunt a caterpillar'] = function(){
	var sim = outside(10 * W + 14);
	sim.addBug(Sim.CATERPILLAR, 10 * W + 24);
	band(sim, 8, 0, Sim.WORKER, 10 * W + 14, 'me');
	run(sim, 90 * Sim.TPS, function(){
		if(sim.bugs.length && sim.now % 20 === 0) order(sim, 'act', sim.bugs[0].at);
		return !sim.bugs.length;
	});
	assert(!sim.bugs.length && sim.surface_food >= 8);
};

tests['foragers find a caterpillar by themselves'] = function(){
	var sim = game({alone: true});
	flat(sim);
	sim.colonies[0].behavior = {forage: 100, dig: 0, nurse: 0};
	sim.colonies[0].auto_jobs = false;
	sim.addBug(Sim.CATERPILLAR, 12 * W + 14);
	run(sim, 5 * 60 * Sim.TPS, function(){ return !sim.bugs.length; });
	assert(!sim.bugs.length);
};

tests['sow bugs roll up, and nothing else'] = function(){
	var sim = outside(20 * W + 20), bug = sim.addBug(Sim.SOW_BUG, 10 * W + 20);
	var guards = band(sim, 6, 0, Sim.SOLDIER, bug.at);
	run(sim, 10);
	assert(bug.rest > 0);
	run(sim, 60 * Sim.TPS);
	assert.strictEqual(sim.bugs.length, 1);
	assert.strictEqual(guards.filter(function(a){ return sim.ants.indexOf(a) >= 0; }).length, 6);
};

tests['soldiers on patrol do not gather around an ant lion or a spider'] = function(){
	[1, 2, 3].forEach(function(seed){
		var sim = new Sim({seed: seed}), looks = 0, crowds = 0;
		for(var i = 0; i < 8 * 60 * Sim.TPS && !sim.over; i++){
			sim.tick();
			if(i % 40 || i < 60 * Sim.TPS) continue;
			sim.bugsOf(Sim.ANT_LION).concat(sim.spider || []).forEach(function(beast){
				looks++;
				if(sim.ants.filter(function(ant){
					return ant.patrol && !ant.alarmed && !ant.called && !ant.raiding && Math.abs(ant.at % W - beast.at % W) <= 2 &&
						Math.abs(Math.floor(ant.at / W) - Math.floor(beast.at / W)) <= 2;
				}).length >= 4) crowds++;
			});
		}
		assert(looks > 100 && crowds < looks * 0.04, crowds + ' crowds in ' + looks + ' looks');
	});
};

tests['an ant lion eats who walks into its pit'] = function(){
	var sim = outside(10 * W + 14), pit = 10 * W + 20;
	sim.digPit(pit);
	order(sim, 'move', 10 * W + 26);
	run(sim, 10);
	var eaten = 0;
	for(var i = 0; i < 12 && !eaten; i++){
		sim.bugs[0].full = 0;
		band(sim, 1, 1, Sim.WORKER, pit);
		run(sim, 5 * Sim.TPS);
		eaten = sim.colonies[1].stats.eaten;
	}
	assert(eaten > 0);
	assert.strictEqual(sim.bugs[0].at, pit);
	//a band kills it, and there is no food left over
	sim.bugs[0].full = 0;
	sim.colonies[0].health = 50;
	sim.players.me.ant && (sim.players.me.ant.at = pit + 4);
	for(i = 0; i < LAYER; i++) sim.takeFood(i);
	sim.colonies[0].alarm.fill(200);
	band(sim, 12, 0, Sim.SOLDIER, pit);
	run(sim, 30 * Sim.TPS, function(){ return !sim.bugs.length; });
	assert(!sim.bugs.length);
	assert.strictEqual(sim.surface_food, 0);
	assert(sim.colonies[0].health > 60);
	//another one digs in later, on the same half
	sim.experiment = false;
	sim.now = sim.lion_due;
	sim.event_due = Infinity;
	sim.runBugs();
	assert.strictEqual(sim.bugsOf(Sim.ANT_LION).length, 2);		//both halves were empty
};

tests['rain floods the deep parts and washes scents away'] = function(){
	var sim = game({alone: true}), c = sim.colonies[0], column = 6, i;
	alone(sim);
	for(i = H + 10; i < 2 * H - 1; i++) sim.carve(i * W + column);
	sim.tick();
	var low = band(sim, 1, 0, Sim.WORKER, (2 * H - 2) * W + column)[0], high = band(sim, 1, 0, Sim.WORKER, c.queen.at)[0];
	low.job = high.job = 'nurse';
	c.brood.push({tile: (2 * H - 2) * W + column, age: 0, kind: 0});
	c.trail[500] = c.alarm[500] = 250;
	sim.startEvent('rain', 5);
	sim.event.from = sim.now;
	sim.event.depth = 12;
	run(sim, 20 * Sim.TPS);
	assert(sim.water >= 8, sim.water + ' rows');
	assert(c.trail[500] < 5 && c.alarm[500] < 5);
	assert(!sim.wet(low.at) && low.hp > 0, 'it did not climb');
	assert(!c.brood.some(function(egg){ return sim.wet(egg.tile); }));
	//who can not get out drowns
	var pit = (2 * H - 3) * W + 20;
	sim.carve(pit);
	var lost = band(sim, 1, 0, Sim.WORKER, pit)[0];
	run(sim, 15 * Sim.TPS);
	assert(sim.ants.indexOf(lost) < 0);
	assert.strictEqual(c.stats.expired, 1);
	assert(high.hp > 0 && c.queen.hp === Sim.HP[Sim.QUEEN]);
	run(sim, 90 * Sim.TPS);
	assert(!sim.event && sim.water === 0);
	check(sim);
};

tests['a queen too deep in the nest drowns'] = function(){
	[true, false].forEach(function(led){
		var sim = game({alone: true}), queen = sim.colonies[1].queen, i;
		for(i = H + 10; i < 2 * H - 1; i++) sim.carve(i * W + queen.at % W);
		queen.at = (2 * H - 2) * W + queen.at % W;
		if(led){		//by a player, who does nothing
			sim.addPlayer('me', 1);
			sim.command('me', {type: 'exchange', id: queen.id});
			assert(sim.colonies[1].queen === sim.players.me.ant);
		}
		sim.fields_stale = true;
		sim.startEvent('rain', 5);
		sim.event.from = sim.now;
		run(sim, 60 * Sim.TPS, function(){ return sim.over; });
		//by herself, she climbs up in time
		if(led) assert(sim.over && sim.winner === 0);
		else assert(!sim.over && queen.hp === Sim.HP[Sim.QUEEN] && !sim.wet(queen.at));
	});
};

//what is wrong in the rooms of a nest, as it is right now
function rooms(sim, side){
	var c = sim.colonies[side], out = {};
	c.rooms.forEach(function(room){ if(room.done) out[room.kind] = room; });
	return out;
}

tests['the ants dig rooms: for the queen, for the young, and for food'] = function(){
	for(var seed = 1; seed < 7; seed++){
		var sim = game({seed: seed, alone: true, experiment: false});
		sim.runEvent = function(){};
		sim.spider_due = Infinity;
		run(sim, 4 * 60 * Sim.TPS);
		[0, 1].forEach(function(side){
			var c = sim.colonies[side], r = rooms(sim, side), name = 'seed ' + seed + ' side ' + side + ': ';
			assert(r.queen && r.brood, name + 'rooms ' + JSON.stringify(Object.keys(r)));
			assert.strictEqual(c.queen.at, r.queen.at, name + 'the queen is not in her chamber');
			//far from the way in, and dry in any rain
			assert(c.exit[c.queen.at] >= 12, name + 'only ' + c.exit[c.queen.at] + ' steps from the entrance');
			sim.water = Sim.DEEP;
			c.rooms.forEach(function(room){ if(room.kind !== 'food') room.tiles.forEach(function(tile){ assert(!sim.wet(tile), name + room.kind); }); });
			sim.water = 0;
			//no two rooms in one place
			var all = [].concat.apply([], c.rooms.map(function(room){ return room.tiles; }));
			assert.strictEqual(all.length, all.filter(function(tile, i){ return all.indexOf(tile) === i; }).length);
			//food is in the stores, or on its way there
			var food = 0, right = 0;
			for(var i = LAYER; i < 2 * LAYER; i++)
				if(sim.food[i] && (i % W >= W / 2) === (side === 1)){
					food++;
					if(sim.shelves(c).indexOf(i) >= 0) right++;
				}
			assert(right >= food - 2 || c.rooms.some(function(room){ return !room.done; }), name + right + ' of ' + food + ' pieces in the stores');
		});
		check(sim);
	}
};

//In the long run 46% are there, but one game differs a lot from the next
tests['nurses carry the eggs to the nursery'] = function(){
	var sim, seen = 0, there = 0, carried = 0, n;
	for(n = 0; n < 480; n++){
		if(n % 60 === 0){
			sim = game({seed: 5 + n / 60, alone: true, experiment: false});
			sim.runEvent = function(){};
			run(sim, 3 * 60 * Sim.TPS);
		}
		run(sim, Sim.TPS);
		sim.colonies.forEach(function(c){
			c.brood.forEach(function(egg){
				seen++;
				if(egg.by){
					carried++;
					var nurse = sim.ants.filter(function(ant){ return ant.id === egg.by; })[0];
					assert(nurse && nurse.egg === egg, 'nobody carries it');
				} else if(c.nursery[egg.tile] === 0) there++;
			});
		});
	}
	assert(seen > 800 && there > seen * 0.33 && carried > 20, there + ' of ' + seen + ' in the nursery, ' + carried + ' carried');
	//also after loading, in the middle of it
	run(sim, 20000, function(){ return sim.colonies[0].brood.some(function(egg){ return egg.by; }); });
	var copy = Sim.load(sim.save()), egg = copy.colonies[0].brood.filter(function(egg){ return egg.by; })[0];
	assert(copy.ants.some(function(ant){ return ant.id === egg.by && ant.egg === egg; }));
	assert.strictEqual(sim.addPlayer('me', 0) && sim.snapshot('me').carried.length >= 1, true);
};

tests['the dead are carried out of the nest'] = function(){
	var sim = game({alone: true}), c = sim.colonies[0], victim = band(sim, 1, 1, Sim.WORKER, c.queen.at + 1)[0], lay = {};
	victim.hp = 0;
	sim.bury();
	assert(sim.corpses.length === 1 && sim.corpses[0].tile >= LAYER);
	run(sim, 90 * Sim.TPS, function(){
		sim.corpses.forEach(function(corpse){ if(corpse.by) lay.carried = true; if(!corpse.by && corpse.tile < LAYER) lay.out = corpse.tile; });
		return lay.out;
	});
	assert(lay.carried && lay.out, JSON.stringify(sim.corpses));
	assert(c.exit[lay.out] >= 5, 'right at the entrance');
	run(sim, 60 * Sim.TPS);
	assert.strictEqual(sim.corpses.length, 0);
};

tests['young ants nurse, old ones look for food'] = function(){
	var sim = game({seed: 6, alone: true, experiment: false}), age = {};
	run(sim, 4 * 60 * Sim.TPS);
	sim.ants.forEach(function(ant){
		if(ant.side || ant.kind !== Sim.WORKER) return;
		age[ant.job] = age[ant.job] || [];
		age[ant.job].push(ant.id);
	});
	function mean(list){ return list.reduce(function(a, b){ return a + b; }, 0) / list.length; }
	assert(mean(age.nurse) > mean(age.forage), JSON.stringify(age));
};

tests['a double click on the hole, the daylight or the grass next to it leads out'] = function(){
	[0, 1].forEach(function(side){
		var spots = [0, 1, -1, 2, W];		//the hole, the grass on both sides, and the daylight below
		spots.forEach(function(off){
			var sim = game({alone: true, seed: 11 + side});
			sim.addPlayer('me', side);
			var e = sim.entrances[side], me = sim.players.me.ant;
			run(sim, 10);
			order(sim, 'act', e.bottom + off);
			run(sim, 60 * Sim.TPS, function(){ return me.at < LAYER; });
			assert.strictEqual(me.at, e.top, 'side ' + side + ', ' + off);
			assert.strictEqual(sim.entrances.length, 2);
			//and back in, from the rim of the hole
			run(sim, 5);
			order(sim, 'move', e.top + 4);
			run(sim, 100);
			order(sim, 'act', e.top + 1 - W);
			run(sim, 100, function(){ return me.at >= LAYER; });
			assert(me.at >= LAYER, 'not in');
		});
	});
	//with as many entrances as there can be, all of the grass leads to one
	var sim = game({alone: true}), i;
	sim.addPlayer('me', 0);
	for(i = 0; i < 3; i++) sim.addEntrance(0, (4 + i * 8) * W + 40 / 2 - i * 6);
	run(sim, 5);
	var count = sim.entrances.length;
	order(sim, 'act', H * W + 25);
	run(sim, 60 * Sim.TPS, function(){ return sim.players.me.ant.at < LAYER; });
	assert(sim.players.me.ant.at < LAYER);
	assert.strictEqual(sim.entrances.length, count);
};

tests['a foot kills what is under it, and only that'] = function(){
	var sim = outside(20 * W + 30), spot = 10 * W + 20;
	sim.addSpider(spot + 20);
	sim.spider.full = 99999;
	var under = band(sim, 3, 0, Sim.WORKER, spot), beside = band(sim, 3, 0, Sim.WORKER, spot + 9), below = band(sim, 3, 0, Sim.WORKER, sim.colonies[0].queen.at);
	under.concat(beside, below).forEach(function(a){ a.leader = 'nobody'; });		//they stand still
	sim.startEvent('feet', spot);
	run(sim, 6 * Sim.TPS);
	function alive(a){ return sim.ants.indexOf(a) >= 0; }
	assert.strictEqual(under.filter(alive).length, 0);
	assert.strictEqual(beside.filter(alive).length, 3);
	assert.strictEqual(below.filter(alive).length, 3);
	assert(sim.spider && !sim.event);
};

tests['the lawn mower takes everybody outside in its way'] = function(){
	var sim = outside(20 * W + 30), lane = band(sim, 9, 0, Sim.WORKER, 10 * W + 20), away = band(sim, 5, 0, Sim.WORKER, 28 * W + 20);
	var below = band(sim, 5, 0, Sim.WORKER, sim.colonies[0].queen.at);
	lane.concat(away, below).forEach(function(a){ a.leader = 'nobody'; });
	sim.startEvent('mower', 10 * W + 20);
	assert(sim.event.from - sim.now >= 5 * Sim.TPS, 'no time to run');
	run(sim, 60 * Sim.TPS, function(){ return !sim.event; });
	function alive(a){ return sim.ants.indexOf(a) >= 0; }
	assert.strictEqual(lane.filter(alive).length, 0);
	assert.strictEqual(away.filter(alive).length, 5);
	assert.strictEqual(below.filter(alive).length, 5);
	assert.strictEqual(sim.colonies[0].stats.killed, 9);
};

tests['rain, feet and the mower all come in a long game'] = function(){
	var seen = {}, sim = game({alone: true, experiment: false, seed: 4, level: 1});
	sim.queenDies = function(queen){ queen.hp = 300; sim.ants.push(queen); };	//go on forever
	run(sim, 40 * 60 * Sim.TPS, function(){
		if(sim.event) seen[sim.event.kind] = true;
		if(sim.now % 997 === 0) sim.colonies.forEach(function(c){ c.queen.hp = 300; });
		return seen.rain && seen.feet && seen.mower;
	});
	assert(seen.rain && seen.feet && seen.mower, JSON.stringify(seen));
	assert(!seen.spray);
	var house = new Sim({seed: 5, house: true});
	run(house, 20 * 60 * Sim.TPS, function(){
		if(house.event) seen[house.event.kind] = house.now;
		return seen.spray || house.over;
	});
	assert(seen.spray && !house.bugsOf(Sim.ANT_LION).length);
};

tests['alarm scent makes ants stay, until it fades'] = function(){
	var sim = outside(10 * W + 20), c = sim.colonies[0];
	sim.command('me', {type: 'alarm', on: true});
	for(var i = 0; i < 4; i++){
		order(sim, 'move', 10 * W + 24); run(sim, 40);
		order(sim, 'move', 10 * W + 20); run(sim, 40);
	}
	sim.command('me', {type: 'alarm', on: false});
	assert(c.alarm[10 * W + 22] > 100);
	assert(sim.snapshot('me').alarm === false);
	var guards = band(sim, 6, 0, Sim.WORKER, 10 * W + 22);
	guards.forEach(function(a){ a.job = 'forage'; });
	sim.command('me', {type: 'behavior', forage: 100, dig: 0, nurse: 0});
	run(sim, 30 * Sim.TPS);
	var staying = guards.filter(function(a){ return Math.abs(a.at % W - 22) < 6 && Math.abs(Math.floor(a.at / W) - 10) < 5; }).length;
	assert(staying >= 4, staying + ' of 6 stayed');
	//they fight who comes near
	var foe = band(sim, 1, 1, Sim.WORKER, 10 * W + 23)[0];
	run(sim, 20 * Sim.TPS, function(){ return sim.ants.indexOf(foe) < 0; });
	assert(sim.ants.indexOf(foe) < 0);
	run(sim, 8 * 60 * Sim.TPS);
	assert(c.alarm[10 * W + 22] < 8);
};

tests['rocks can be carried, and close an entrance for a while'] = function(){
	var sim = game(), me = sim.players.me.ant, gate = sim.entrances[1].top, rock = gate - 3 * W;
	flat(sim);
	alone(sim);
	sim.terrain[rock] = Sim.PEBBLE;
	sim.fields_stale = true;
	me.at = rock - 4;
	order(sim, 'act', rock);
	run(sim, 200, function(){ return me.holds; });
	assert.strictEqual(me.holds, 'rock');
	assert(sim.passable(rock) && sim.terrain[rock] < 9);
	assert.strictEqual(sim.snapshot('me').you.holds, 'rock');
	order(sim, 'act', gate);
	run(sim, 300, function(){ return !me.holds; });
	assert(!me.holds && sim.blocked(gate));
	check(sim);
	//those inside get it out of the way, the more of them the faster
	band(sim, 5, 1, Sim.WORKER, sim.colonies[1].queen.at).forEach(function(a){ a.job = 'forage'; });
	run(sim, 2 * Sim.TPS);
	assert(sim.blocked(gate));
	run(sim, 60 * Sim.TPS, function(){ return !sim.blocked(gate); });
	assert(!sim.blocked(gate));
	run(sim, 20 * Sim.TPS);
	assert(sim.ants.some(function(a){ return a.side === 1 && a.at < LAYER; }));
	//a big rock stays where it is
	sim.terrain[rock] = 9;
	sim.fields_stale = true;
	order(sim, 'act', rock);
	run(sim, 200);
	assert(!me.holds && sim.terrain[rock] === 9);
};

tests['a rock can be put down anywhere, also where the ant is'] = function(){
	var here = 10 * W + 20, sim, me;
	function holding(){
		sim = outside(here);
		me = sim.players.me.ant;
		me.holds = 'rock';
		sim.fields_stale = true;
	}
	function down(tile){
		run(sim, 200, function(){ return !me.holds; });
		assert(!me.holds, 'still has it');
		if(tile !== undefined) assert.strictEqual(sim.terrain[tile], Sim.PEBBLE);
		run(sim, 40);
		assert(sim.passable(me.at), 'stands on it');
		check(sim);
	}
	//on itself
	holding(); order(sim, 'act', here); down(here);
	//The first tap makes it walk there, the second one comes a bit later. Next to
	//the ant and further away
	[1, W + 1, 3, 5 * W].forEach(function(away){
		[1, 4, 8, 12, 30].forEach(function(later){
			holding(); order(sim, 'move', here + away); run(sim, later); order(sim, 'act', here + away); down(here + away);
		});
	});
	//with the button, also while it walks
	holding(); sim.command('me', {type: 'put'}); down(here);
	holding(); order(sim, 'move', here + 9); run(sim, 9); sim.command('me', {type: 'put'}); down();
	//food in the way: next to it
	holding(); sim.putFood(here); order(sim, 'act', here); down();
	assert(sim.food[here] && sim.terrain[here] < 9);
	//it can walk on
	order(sim, 'move', here + 6); run(sim, 200); assert.strictEqual(me.at, here + 6);
};

tests['three stones are carried away one by one'] = function(){
	var sim = outside(10 * W + 20), me = sim.players.me.ant, rock = 10 * W + 22;
	sim.terrain[rock] = 13;
	sim.fields_stale = true;
	for(var n = 3; n > 0; n--){
		order(sim, 'act', rock);
		run(sim, 100, function(){ return me.holds; });
		assert.strictEqual(me.holds, 'rock', 'stone ' + n);
		order(sim, 'act', (15 + n) * W + 20);
		run(sim, 200, function(){ return !me.holds; });
		assert.strictEqual(sim.terrain[(15 + n) * W + 20], Sim.PEBBLE);
	}
	assert(sim.passable(rock));
};

tests['the young can be carried'] = function(){
	var sim = game(), c = sim.colonies[0], me = sim.players.me.ant, from = c.queen.at + 1;
	var to = c.rooms[0].tiles.filter(function(i){ return sim.link[i] < 0 && Sim.help.apart(i, from) > 1 && i !== c.queen.at; })[0];
	alone(sim);
	[from, to].forEach(function(i){ sim.clearFood(i); });
	c.brood = [{tile: from, age: 100, kind: Sim.SOLDIER}];
	order(sim, 'act', from);
	run(sim, 200, function(){ return me.holds; });
	assert(me.holds && !c.brood.length);
	assert.strictEqual(sim.snapshot('me').you.holds, 'young');
	var copy = Sim.load(sim.save());
	assert.strictEqual(copy.players.me.ant.holds.kind, Sim.SOLDIER);
	order(sim, 'act', to);
	run(sim, 200, function(){ return !me.holds; });
	assert.strictEqual(c.brood[0].tile, to);
	assert.strictEqual(c.brood[0].kind, Sim.SOLDIER);
};

tests['the yellow ant can be the queen, inside the nest'] = function(){
	var sim = game({experiment: false}), c = sim.colonies[0], old = c.queen, me = sim.players.me.ant;
	sim.command('me', {type: 'exchange', id: old.id});
	assert(c.queen === me && me.kind === Sim.QUEEN && old.kind === Sim.WORKER);
	order(sim, 'move', sim.entrances[0].top + 3);
	assert(!me.path);
	var deeper = me.at + 5 * W;
	order(sim, 'act', deeper);
	run(sim, 60 * Sim.TPS, function(){ return me.at === deeper; });
	assert.strictEqual(me.at, deeper);
	run(sim, 5);
	assert.strictEqual(c.home[deeper], 0);
	check(sim);
	var copy = Sim.load(sim.save('me'));
	assert(copy.colonies[0].queen && copy.colonies[0].queen.player === null);
	sim.command('me', {type: 'exchange', id: old.id});
	assert(c.queen === old && me.kind === Sim.WORKER);
	sim.command('me', {type: 'exchange', id: old.id});
	me.hp = 0;
	sim.bury();
	assert(sim.over && sim.winner === 1);
};

tests['half of the followers can be released'] = function(){
	var sim = game();
	sim.command('me', {type: 'recruit', count: 9});
	sim.command('me', {type: 'release', half: true});
	assert.strictEqual(sim.snapshot('me').you.followers, 4);
};

tests['Auto looks after the jobs until the player does'] = function(){
	var sim = game({experiment: false});
	assert.deepStrictEqual(sim.snapshot('me').auto, [true, true]);
	for(var i = LAYER; i < 2 * LAYER; i++) sim.clearFood(i);
	run(sim, 6 * Sim.TPS);
	assert.strictEqual(sim.colonies[0].behavior.forage, 80);
	sim.command('me', {type: 'behavior', forage: 0, dig: 1, nurse: 1});
	run(sim, 6 * Sim.TPS);
	assert.strictEqual(sim.colonies[0].behavior.forage, 0);
	assert.deepStrictEqual(sim.snapshot('me').auto, [false, true]);
	sim.command('me', {type: 'auto', what: 'jobs', on: true});
	assert(sim.colonies[0].behavior.forage > 0);
};

tests['the captain calls ants to food, and another takes its place'] = function(){
	var sim = game({experiment: false, seed: 11}), c = sim.colonies[1], called = 0;
	run(sim, 4 * 60 * Sim.TPS, function(){
		called = Math.max(called, sim.ants.filter(function(a){ return a.called; }).length);
		return called;
	});
	assert(called > 0, 'nobody was called');
	assert.strictEqual(sim.colonies[0].captain, -1);		//the yellow ant leads there
	var first = c.captain;
	assert(/Captain/.test(sim.describe(first).name));
	sim.ants.forEach(function(a){ if(a.id === first) a.hp = 0; });
	sim.bury();
	run(sim, 6 * Sim.TPS);
	assert(c.captain !== first && sim.ants.some(function(a){ return a.id === c.captain; }));
};

tests['breeders hatch, eat and wait'] = function(){
	var sim = game();
	sim.command('me', {type: 'caste', worker: 0, soldier: 0, breeder: 100});
	run(sim, 100 * Sim.TPS);
	var n = sim.count(0, Sim.BREEDER);
	assert(n > 2);
	assert(sim.ants.every(function(a){ return a.kind !== Sim.BREEDER || a.at >= LAYER; }));
	assert.strictEqual(sim.snapshot('me').colonies[0].breeders, n);
	sim.command('me', {type: 'recruit', count: 20});
	assert(sim.ants.every(function(a){ return a.kind !== Sim.BREEDER || a.leader === null; }));
};

tests['an ant can be asked what it does'] = function(){
	var sim = game(), queen = sim.colonies[1].queen;
	assert.strictEqual(sim.snapshot('me').look, undefined);
	sim.command('me', {type: 'look', id: queen.id});
	assert.deepStrictEqual(sim.snapshot('me').look, {id: queen.id, name: 'Red queen', does: 'Lays eggs', health: 100});
	sim.command('me', {type: 'look', id: 999999});
	assert.strictEqual(sim.snapshot('me').look, null);
	sim.command('me', {type: 'look'});
	assert.strictEqual(sim.snapshot('me').look, undefined);
};

tests['ground that rocks close in is opened, also in the corners of the map'] = function(){
	[[0, 1, 64, 2, 65, 128], [63, 62, 127, 61, 126, 191], [31 * W, 31 * W + 1, 30 * W, 31 * W + 2, 30 * W + 1, 29 * W]].forEach(function(tiles){
		var sim = new Sim({seed: 5}), fills = 0;
		tiles.forEach(function(tile, i){ sim.terrain[tile] = i < 3 ? 0 : Sim.PEBBLE; });
		sim.fill = function(){
			assert(++fills < 100, 'it never ends');
			return Sim.prototype.fill.apply(this, arguments);
		};
		sim.openPockets(14 * W + 12);
		var reach = new Int16Array(W * Sim.H * 2);
		sim.fill(reach, [14 * W + 12]);
		for(var i = 0; i < LAYER; i++) assert(reach[i] >= 0 || !sim.passable(i), 'closed in at ' + i);
	});
	//two that never got ready
	new Sim({seed: 1511125307, campaign: true, black: 19, red: 17});
	new Sim({seed: 4165561068, campaign: true, black: 20, red: 0});
};

tests['a full game: landing, growing, flying, moving on'] = function(){
	var yard = new Yard({seed: 3, level: 1}), sim = yard.sim, i;
	sim.addPlayer('me', Sim.BLACK, 'You');
	var me = sim.players.me.ant;
	assert(me.kind === Sim.QUEEN && me.at < LAYER && sim.snapshot('me').landing);
	run(sim, 100);
	assert.strictEqual(sim.colonies[0].brood.length, 0);
	order(sim, 'move', 12 * W + 14);
	run(sim, 200, function(){ return me.at === 12 * W + 14; });
	//it can be saved before she has dug in
	var early = Yard.load(JSON.parse(JSON.stringify(yard.save())));
	early.sim.command('me', {type: 'dig'});
	run(early.sim, 5);
	assert.strictEqual(early.sim.landing, -1);
	sim.command('me', {type: 'dig'});
	run(sim, 5);
	assert(sim.colonies[0].queen === me && me.player === null && me.at >= LAYER);
	check(sim);
	for(i = 0; i < 20 * Sim.TPS; i++) yard.tick();
	assert(sim.players.me.ant && sim.players.me.ant.kind === Sim.WORKER);
	assert.strictEqual(sim.colonies[0].captain, -1);
	//no flight without breeders
	assert.strictEqual(yard.fly(), 0);
	for(i = 0; i < 14; i++) sim.addAnt(0, Sim.BREEDER, me.at);
	yard.automatic = false;
	var landed = yard.fly();
	assert(landed >= 2 && landed <= 7 && yard.queens === landed);
	assert.strictEqual(sim.count(0, Sim.BREEDER), 0);
	var near = yard.landingPlaces(yard.active, 0);
	assert(near.every(function(p){ return yard.distance(p, yard.active) <= 3; }));
	assert(!yard.place(15));		//too far
	assert(yard.place(near[0]));
	assert.strictEqual(yard.owner(near[0]) % 2, 0);
	assert(!yard.enter(15));
	assert(yard.enter(near[0]));
	assert(yard.sim !== sim && yard.active === near[0]);
	yard.sim.addPlayer('me', Sim.BLACK, 'You');
	for(i = 0; i < 200; i++) yard.tick();
	check(yard.sim);
};

tests['a full game goes on when a queen dies, until the end'] = function(){
	var yard = new Yard({seed: 8});
	yard.sim.addPlayer('me', Sim.BLACK, 'You');
	yard.sim.command('me', {type: 'dig'});
	for(var i = 0; i < 50; i++) yard.tick();
	yard.sim.colonies[1].queen.hp = 0;
	yard.sim.bury();
	assert(!yard.sim.over && !yard.sim.colonies[1].queen);
	for(i = 0; i < 60 * Sim.TPS; i++) yard.tick();
	check(yard.sim);
	yard.sim.snapshot('me');
	assert.strictEqual(yard.owner(yard.active), 0);
	var data = JSON.parse(JSON.stringify(yard.save())), copy = Yard.load(data);
	var again = JSON.parse(JSON.stringify(copy.save()));
	again.sim.version = data.sim.version;		//goes up, so that the page draws it all again
	assert.deepStrictEqual(again, data);
	for(i = 0; i < 300; i++) copy.tick();
	//our queen dies: the others are still there
	yard.settle(yard.active + 1, 0);
	yard.sim.colonies[0].queen.hp = 0;
	yard.sim.bury();
	yard.tick();
	assert(yard.lost && !yard.over);
	assert(yard.enter(yard.active + 1) && !yard.lost);
	yard.sim.colonies[0].queen.hp = 0;
	yard.sim.bury();
	yard.patches.forEach(function(ants){ ants[0] = 0; });
	yard.tick();
	assert(yard.over && !yard.won);
	//and winning
	var won = new Yard({seed: 9});
	won.patches.forEach(function(ants, p){ ants[1] = 0; ants[0] = Yard.inHouse(p) && p % 16 > 10 ? 50 : 0; });
	won.check();
	assert(won.over && won.won);
};

tests['a patch in the house has both colonies or one'] = function(){
	var yard = new Yard({seed: 2});
	yard.patches[12] = [40, 0];
	assert(yard.enter(12));
	assert(yard.sim.house && !yard.sim.colonies[1].queen && yard.sim.count(0) === 40);
	yard.sim.addPlayer('me', 0);
	for(var i = 0; i < 3 * 60 * Sim.TPS; i++) yard.tick();
	check(yard.sim);
	assert(!yard.sim.over);
	yard.patches[13] = [60, 90];
	assert(yard.enter(13));
	assert.strictEqual(yard.sim.count(1), 90);
	assert(yard.sim.colonies[1].tunnels >= 90, 'no room for them');
	for(i = 0; i < 60 * Sim.TPS && !yard.lost; i++) yard.tick();
};

//A guest at so many ticks from the host, who sends the yellow ant to and fro.
//The first order is never given: no picture has come yet.
//Returns how far its ant was from where the host had it, the same time after the order.
function guest(sim, up, down, orders, wait, uneven, type){
	var ahead = new Ahead(), mail = [], sent = 0, heard = [0, 0], line = [], far = [], stops = 0, slow = 0, stop = ahead.stop;
	var view = {food: []}, me = sim.players.me.ant, shown = null, seen = null, was = null, jumps = 0, back = 0;
	ahead.stop = function(time){ stops++; stop.call(ahead, time); };
	for(var t = 0; t < orders.length * wait; t++){
		var time = t * 50;
		if(t % wait === 0 && ahead.newest){
			var tile = orders[t / wait](sim), command = {type: type || 'move', x: tile % W, y: Math.floor(tile / W)};
			mail.push({at: t + up + (uneven ? sent * 7 % 3 : 0), command: command});
			ahead.order(command, ++sent, time, view, ahead.place(me.id, shown, time), (up + down) * 50);
			var goal = type ? ahead.goal : sim.nearestOpen(tile);
			if(ahead.id < 0) slow++;
			else if(ahead.goal !== goal) slow++;
		}
		while(mail.length && mail[0].at <= t){
			heard = [heard[0] + 1, sim.now + 1];
			sim.command('me', mail.shift().command);
		}
		me.hp = 1e6;		//no enemy stops it
		sim.tick();
		var picture = sim.snapshot('me', seen);
		seen = picture.version;
		picture.heard = heard;
		line.push(picture);
		if(line.length <= down) continue;
		picture = line.shift();
		if(picture.terrain){
			view.terrain = Sim.terrainOf(picture.terrain);
			view.entrances = picture.entrances;
		}
		ahead.hear(picture, time);
		var ant = Sim.unpack(picture.ants).filter(function(a){ return a.id === me.id; })[0];
		shown = [ant.x, ant.y];
		var place = ahead.place(me.id, shown, time);
		assert(isFinite(place[0]) && isFinite(place[1]));
		far.push(Math.hypot(place[0] - shown[0], place[1] - shown[1]));
		//through an entrance, and any other step that is too far for an ant
		var gone = was ? Math.hypot(place[0] - was[0], place[1] - was[1]) : 0;
		if(was && (place[1] < H * Sim.TILE) !== (was[1] < H * Sim.TILE)) jumps++;
		else if(gone > 30) back++;
		was = place;
		ahead.settle(picture, shown, time);
	}
	return {jumps: jumps, back: back, stops: stops, slow: slow, most: Math.max.apply(null, far), end: far[far.length - 1], ahead: ahead};
}

tests['a guest sends the yellow ant ahead of the host, and it goes the same way'] = function(){
	[[2, 3], [5, 7], [0, 1]].forEach(function(delay){
		var sim = game({seed: 3 + delay[0]});
		alone(sim);
		flat(sim);
		var ant = sim.players.me.ant, seed = 5;
		ant.at = 10 * W + 20;
		ant.next = -1;
		ant.energy = 1e9;
		for(var i = 0; i < 160; i++) sim.terrain[(i * 7919) % LAYER] = Sim.BOULDER;
		sim.terrain[ant.at] = 0;
		function somewhere(){
			seed = seed * 16807 % 2147483647;
			return seed % LAYER;
		}
		//new orders while it is still on its way, and time to arrive
		[7, 23, 420].forEach(function(wait){
			var orders = [];
			for(var i = 0; i < (wait > 100 ? 10 : 40); i++) orders.push(somewhere);
			sim.bugs = [];
			sim.spider = null;
			var out = guest(sim, delay[0], delay[1], orders, wait);
			assert.strictEqual(out.stops, 0, 'went another way than the host: ' + out.stops + ' times, delay ' + delay + ', every ' + wait);
			assert.strictEqual(out.slow, 0, 'did not go at once');
			//7 pixels a tick, for as long as the answer takes
			assert(out.most <= (delay[0] + delay[1] + 3) * 7 * 1.5 + 32, 'too far ahead: ' + out.most);
			if(wait > 400) assert.strictEqual(out.end, 0);
			//a line that is not even: now and then another way, but hardly ever back to the host
			out = guest(sim, delay[0], delay[1], orders, wait, true);
			assert.strictEqual(out.slow, 0);
			assert(out.stops <= 2, 'gave up ' + out.stops + ' times, delay ' + delay + ', every ' + wait);
		});
	});
};

tests['a guest sees the yellow ant go through an entrance in one go'] = function(){
	var sim = game({seed: 4});
	alone(sim);
	flat(sim);
	var ant = sim.players.me.ant, home = sim.entrances.filter(function(e){ return e.side === 0; })[0];
	ant.at = home.top + 6;
	ant.next = -1;
	var deep = sim.colonies[0].queen.at, up = home.top + 9, way = [null, function(){ return deep; }, function(){ return up; }, function(){ return deep; }];
	var out = guest(sim, 3, 4, way, 400);
	assert.strictEqual(out.slow, 0);
	assert.strictEqual(out.end, 0);
	assert(out.jumps === 3 && out.back === 0, 'layers ' + out.jumps + ', back ' + out.back);
};

tests['a guest sends the yellow ant ahead to dig, and it does not slide'] = function(){
	[[2, 3], [5, 6], [1, 1]].forEach(function(delay){
		var sim = game({seed: 8 + delay[0]}), orders = [null];
		alone(sim);
		flat(sim);
		var ant = sim.players.me.ant, deep = sim.colonies[0].queen.at, dug = sim.version.map;
		ant.at = deep;
		ant.next = -1;
		for(var i = 0; i < 24; i++) orders.push(function(i){
			return function(){
				//somewhere in the dirt of our nest, and now and then the grass on top
				return i % 8 === 7 ? LAYER + 4 + i : LAYER + W * (3 + i * 5 % 24) + 3 + i * 11 % 26;
			};
		}(i));
		var out = guest(sim, delay[0], delay[1], orders, 60, false, 'act');
		assert(sim.version.map > dug + 10, 'nothing dug');
		assert.strictEqual(out.slow, 0, 'did not go at once');
		assert.strictEqual(out.back, 0, 'jumped');
		assert(out.stops <= 2, 'gave up ' + out.stops + ' times, delay ' + delay);
	});
};

tests['a guest clicks where the yellow ant stands, or where it can not go'] = function(){
	var sim = game({seed: 6});
	alone(sim);
	flat(sim);
	var ant = sim.players.me.ant, i;
	ant.at = 10 * W + 20;
	ant.next = -1;
	//a ring of boulders around a place
	for(i = 0; i < 25; i++) if(i !== 12) sim.terrain[(18 + Math.floor(i / 5)) * W + 40 + i % 5] = Sim.BOULDER;
	function own(){ return ant.at; }
	function shut(){ return 20 * W + 42; }
	['move', 'act'].forEach(function(type){
		var out = guest(sim, 3, 4, [null, own, own, shut, function(){ return 10 * W + 30; }, shut, own], 60, false, type);
		assert.strictEqual(out.back, 0);
		assert.strictEqual(out.end, 0);
		assert.strictEqual(out.ahead.id, -1);
	});
};

tests['a guest lets go of the yellow ant when the host has it somewhere else'] = function(){
	var sim = game();
	alone(sim);
	flat(sim);
	var ant = sim.players.me.ant;
	ant.at = 10 * W + 20;
	ant.next = -1;
	var orders = [function(){ return 10 * W + 40; }, function(){
		return 10 * W + 60;
	}, function(sim){
		//a wind blows it away
		ant.at = 25 * W + 10;
		ant.next = -1;
		ant.path = null;
		return 25 * W + 12;
	}];
	var out = guest(sim, 3, 3, orders, 80);
	assert(out.stops >= 1, 'did not notice');
	assert.strictEqual(out.end, 0);
	assert.strictEqual(out.ahead.id, -1);
};

tests['small pictures tell the same, in any order'] = function(){
	var sim = game({seed: 11}), to = {}, seen = null, line = [], i, count = 0, big = 0;
	sim.addPlayer('friend', Sim.RED);
	var from = Object.create(Net.prototype);
	from.known = {};
	from.soon = {};
	from.whole = 0;
	for(i = 0; i < 600; i++){
		sim.tick();
		if(i === 300) sim.command('me', {type: 'look', id: sim.ants[0].id});
		if(i === 400) sim.command('me', {type: 'look', id: null});
		var full = sim.snapshot('me', seen);
		seen = full.version;
		full.again = null;
		full.game = 1;
		var bytes = Net.toBytes(Net.pack(to, full));
		big += bytes.byteLength;
		delete full.version;
		line.push({bytes: bytes, full: JSON.parse(JSON.stringify(full))});
		if(line.length < 3 && i < 599) continue;
		//sometimes the second one is faster
		if(i > 10 && i % 7 === 0 && line.length > 1) line.unshift(line.splice(1, 1)[0]);
		var next = line.shift(), out = from.unpack(Net.fromBytes(next.bytes));
		assert.deepStrictEqual(out.ants, next.full.ants);
		assert.strictEqual(out.tick, next.full.tick);
		if(i % 7 !== 0 && (i - 1) % 7 !== 0){
			if(!next.full.look) next.full.look = out.look;		//null or nothing
			assert.deepStrictEqual(JSON.parse(JSON.stringify(out)), JSON.parse(JSON.stringify(next.full)));
			count++;
		}
	}
	assert(count > 400);
	assert(big / 600 < 1000, 'pictures of ' + big / 600 + ' bytes');
	//ids in any order, and large ones
	var ants = [5, 1, 3, 4294967295, 70000, 7, 69999, 0];
	assert.deepStrictEqual(Net.fromBytes(Net.toBytes({head: {n: 1}, news: '{}', ants: ants})).ants, ants);
	//one that overtakes the very first
	var late = Object.create(Net.prototype), host = {};
	late.known = {};
	late.soon = {};
	late.whole = 0;
	var a = Net.pack(host, {tick: 1, game: 1, food: [1], side: 0, ants: []}), b = Net.pack(host, {tick: 2, game: 1, food: [2], side: 0, ants: []});
	assert.strictEqual(late.unpack(b), null);
	assert.deepStrictEqual(late.unpack(a).food, [2]);
};

var failed = 0, part = /^(\d+)\/(\d+)$/.exec(only || '');
Object.keys(tests).forEach(function(name, i){
	if(part ? i % part[2] !== part[1] - 1 : only && name.indexOf(only) < 0) return;
	var start = Date.now();
	try {
		tests[name]();
		console.log('ok      ' + name + ' (' + (Date.now() - start) + ' ms)');
	} catch(e){
		failed++;
		console.log('FAILED  ' + name + '\n' + e.stack);
	}
});
console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
