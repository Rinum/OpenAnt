//Tests for the rules of the game. usage: node test/sim.js [part of a name]
var assert = require('assert');
var Sim = require('../js/Game/Sim.js');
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
		sim.takeFood(i);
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
			if(i >= LAYER) stored[side]++; else surface++;
		}
		if(i >= LAYER && sim.terrain[i] === 1) tunnels[side]++;
		if(sim.link[i] >= 0) assert.strictEqual(sim.link[sim.link[i]], i);
	}
	assert.strictEqual(surface, sim.surface_food);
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
		if(!sim.over) assert.strictEqual(queens[s], 1);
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
		order(sim, 'act', tile);						//and out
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

tests['the soldier control decides what hatches'] = function(){
	[0, 100].forEach(function(percent){
		var sim = game(), before = sim.count(0, Sim.SOLDIER);
		sim.command('me', {type: 'soldiers', percent: percent});
		run(sim, 60 * Sim.TPS);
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
	var sim = game({experiment: false}), me = sim.colonies[0].behavior, you = sim.colonies[1].behavior;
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
	['ants', 'brood', 'spider', 'colonies', 'players', 'behavior', 'terrain', 'food', 'entrances', 'tick'].forEach(function(key){
		assert.deepStrictEqual(b[key], a[key], key);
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
		{type: 'behavior', forage: 0, dig: 0, nurse: 0}, {type: 'soldiers', percent: 'many'}, {type: 'recruit', count: -5},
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

var failed = 0;
Object.keys(tests).forEach(function(name){
	if(only && name.indexOf(only) < 0) return;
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
