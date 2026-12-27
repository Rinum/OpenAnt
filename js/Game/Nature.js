/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * Everything in the yard that is not an ant: the spider, the caterpillar, sow
 * bugs, ant lions, rain, human feet, the lawn mower and, in the house, bug
 * spray. It follows the SimAnt manual. Part of the rules, so nothing is drawn
 * here either.
 */
(function(Sim){

var W = Sim.W, H = Sim.H, LAYER = Sim.LAYER, TPS = Sim.TPS, TILE = Sim.TILE;
var xOf = Sim.help.xOf, yOf = Sim.help.yOf, under = Sim.help.under, inside = Sim.help.inside, apart = Sim.help.apart;

var SPIDER = 2;
var SPIDER_SPEED = 5, SPIDER_HP = 320, SPIDER_BITE = 7;
var SPIDER_MEAL = 3 * TPS;			//busy eating
var SPIDER_FULL = 14 * TPS;			//not hunting after a meal

var CATERPILLAR = 1, SOW_BUG = 2, ANT_LION = 3;
var CATERPILLAR_HP = 60, CATERPILLAR_FOOD = 12, CATERPILLAR_SPEED = 1.5;
var SURROUND = 4;					//ants it takes to kill a caterpillar
var SOW_BUGS = 3, SOW_BUG_SPEED = 1.8;
var ANT_LION_HP = 60, ANT_LION_BITE = 6, ANT_LION_FULL = 30 * TPS;

var FIRST_EVENT = 150 * TPS;		//nothing falls from the sky before this
var STEP_TICKS = 32;				//between two footsteps
var SHADOW = 26;					//a foot can be seen coming this long
var FOOT_DOWN = 24;
var FOOT_W = 5, FOOT_H = 10;		//tiles
var MOWER_W = 8, MOWER_LENGTH = 6, MOWER_SPEED = 0.34;	//tiles a tick
var RISE = 45;						//ticks for the water to rise or fall one row
var SPRAY_RADIUS = 13;

Sim.DEEP = 11;						//rows that can flood
Sim.RISE = RISE;
Sim.CATERPILLAR = CATERPILLAR;
Sim.SOW_BUG = SOW_BUG;
Sim.ANT_LION = ANT_LION;
Sim.MOWER_W = MOWER_W;
Sim.MOWER_LENGTH = MOWER_LENGTH;
Sim.FOOT_W = FOOT_W;
Sim.FOOT_H = FOOT_H;
Sim.SHADOW = SHADOW;
Sim.FOOT_DOWN = FOOT_DOWN;
Sim.SPRAY_RADIUS = SPRAY_RADIUS;

//Called once for a new game. Whatever favors a side comes in mirrored pairs.
Sim.prototype.startNature = function(landing){
	this.spider = null;
	this.spider_due = (landing ? 150 : 45) * TPS;
	this.bugs = [];
	this.caterpillar_due = 50 * TPS;
	this.lion_due = -1;
	this.event = null;
	this.event_due = FIRST_EVENT + this.pick(60) * TPS;
	this.water = 0;			//flooded rows at the bottom of the nests
	if(this.experiment)
		return;
	for(var i = 0; i < SOW_BUGS; i++)
		this.addBug(SOW_BUG, this.nearestOpen(this.middle()));
	if(!this.house)
		this.digPits();
};

//somewhere on the line between the two halves
Sim.prototype.middle = function(){
	return (2 + this.pick(H - 4)) * W + W / 2 - this.pick(2);
};

Sim.prototype.runNature = function(){
	this.runSpider();
	this.runBugs();
	this.runEvent();
	this.runWater();
};

//An ant dies, and the colony keeps count of what of: eaten, killed or expired.
Sim.prototype.kill = function(ant, by, text){
	if(ant.hp <= 0)
		return;
	ant.hp = 0;
	ant.by = by;
	if(ant.player !== null)
		this.tell(ant.player, text);
};

/*
 * The spider: hunts ants of both colonies, never goes underground, and is hard
 * to kill. One at a time.
 */

Sim.prototype.addSpider = function(tile){
	if(tile < 0 || under(tile))
		return;
	this.spider = {side: SPIDER, at: tile, next: -1, gone: 0, dir: 1, heading: this.pick(8), hp: SPIDER_HP, rest: 0, full: 0};
};

Sim.prototype.runSpider = function(){
	var spider = this.spider, sim = this;
	if(!spider){
		if(!this.experiment && this.now >= this.spider_due)
			this.addSpider(this.nearestOpen(this.middle()));
		return;
	}
	if(this.now % 10 === 0)
		this.spiderBites(spider);
	//left alone it recovers, so a few bites now and then do not add up
	if(this.now % TPS === 0 && this.now - (spider.hurt || -999) > 4 * TPS)
		spider.hp = Math.min(SPIDER_HP, spider.hp + 12);
	if(spider.full) spider.full--;
	if(spider.rest){
		spider.rest--;
		return;
	}
	if(!this.walk(spider, SPIDER_SPEED))
		return;
	if(!spider.full){
		var near = false;
		for(var i = 0; i < this.ants.length && !near; i++)
			near = apart(this.ants[i].at, spider.at) <= 6;
		if(near){
			if(this.first[spider.at] >= 0)
				return;		//right here
			//between equals at random, or it would mostly hunt one of the colonies
			var n = this.seek(spider.at, 8, function(tile){ return sim.first[tile] >= 0; });
			if(n >= 0)
				return this.walkTo(spider, n);
		}
	}
	this.wander(spider);
};

Sim.prototype.spiderBites = function(spider){
	//While it eats, or when it is full, it only bites those who attack it.
	var sim = this, calm = spider.rest || spider.full, prey = null, count = 0;
	this.neighbors(spider.at, function(ant){
		if(ant.hp > 0 && (!calm || ant.fighting) && sim.pick(++count) === 0) prey = ant;
		return false;
	});
	if(!prey)
		return;
	prey.hp -= SPIDER_BITE * (0.5 + this.random());
	if(prey.hp > 0)
		return;
	prey.hp = 1;
	this.kill(prey, 'eaten', 'The spider ate you!');
	if(!calm) spider.rest = SPIDER_MEAL;
	spider.full = SPIDER_FULL;
	this.bury();
};

//When it dies, it becomes food for the ants.
Sim.prototype.spiderDies = function(){
	this.scatter(this.spider.at, 14);
	this.spider = null;
	this.spider_due = this.now + 90 * TPS;
	this.sayAll('The spider is dead. It left food behind.');
};

Sim.prototype.scatter = function(tile, pieces){
	for(var n = 0, placed = 0; n < 90 && placed < pieces; n++){
		var x = xOf(tile) + this.pick(5) - 2, y = yOf(tile) + this.pick(5) - 2, i = y * W + x;
		if(inside(x, y) && y < H && this.link[i] < 0 && !this.pitAt(i) && this.putFood(i))
			placed++;
	}
};

/*
 * Caterpillars, sow bugs and ant lions
 */

Sim.prototype.addBug = function(kind, tile){
	if(tile < 0 || under(tile))
		return null;
	var bug = {
		kind: kind, side: SPIDER, at: tile, next: -1, gone: 0, dir: 1, heading: this.pick(8), rest: 0, full: 0,
		hp: kind === CATERPILLAR ? CATERPILLAR_HP : kind === ANT_LION ? ANT_LION_HP : 1
	};
	this.bugs.push(bug);
	return bug;
};

Sim.prototype.bugsOf = function(kind){
	return this.bugs.filter(function(bug){ return bug.kind === kind; });
};

Sim.prototype.runBugs = function(){
	var sim = this;
	if(!this.experiment && this.now >= this.caterpillar_due && !this.bugsOf(CATERPILLAR).length)
		this.addBug(CATERPILLAR, this.nearestOpen(this.middle()));
	if(!this.experiment && this.lion_due >= 0 && this.now >= this.lion_due){
		this.lion_due = -1;
		if(!this.house) this.digPits();
	}
	this.bugs.forEach(function(bug){
		if(bug.kind === CATERPILLAR) sim.runCaterpillar(bug);
		else if(bug.kind === SOW_BUG) sim.runSowBug(bug);
		else sim.runAntLion(bug);
	});
};

//ants of any colony next to a tile
Sim.prototype.crowd = function(tile){
	var n = 0;
	this.neighbors(tile, function(ant){
		if(ant.hp > 0) n++;
		return false;
	});
	return n;
};

//Wanders around just asking to be eaten. A few ants can not hold it, but
//when enough of them surround it, it is food.
Sim.prototype.runCaterpillar = function(bug){
	if(this.now % 10 === 0){
		bug.crowd = this.crowd(bug.at);
		if(bug.crowd < SURROUND)
			bug.hp = Math.min(CATERPILLAR_HP, bug.hp + 2);
	}
	if(bug.crowd >= SURROUND || !this.walk(bug, bug.crowd ? CATERPILLAR_SPEED / 2 : CATERPILLAR_SPEED))
		return;
	this.wander(bug, function(tile){ return !this.pitAt(tile); }.bind(this), 0.08);
};

Sim.prototype.caterpillarDies = function(bug){
	this.bugs.splice(this.bugs.indexOf(bug), 1);
	this.scatter(bug.at, CATERPILLAR_FOOD);
	this.caterpillar_due = this.now + (60 + this.pick(40)) * TPS;
	this.sayAll('The ants killed the caterpillar. Food for everybody!');
};

//Does nothing but get in the way, and rolls up when it is touched.
Sim.prototype.runSowBug = function(bug){
	if(bug.full) bug.full--;
	if(bug.rest){
		bug.rest--;
		return;
	}
	if(!bug.full && this.now % 5 === 0 && this.crowd(bug.at)){
		bug.rest = 3 * TPS;
		bug.full = 12 * TPS;
		return;
	}
	if(this.walk(bug, SOW_BUG_SPEED))
		this.wander(bug, function(tile){ return !this.pitAt(tile); }.bind(this), 0.08);
};

//the ant lion whose pit a tile is in, if any
Sim.prototype.pitAt = function(tile){
	for(var i = 0; i < this.bugs.length; i++)
		if(this.bugs[i].kind === ANT_LION && apart(this.bugs[i].at, tile) <= 1)
			return this.bugs[i];
	return null;
};

//one pit in each half where there is none, mirrored if both are new
Sim.prototype.digPits = function(){
	var lions = this.bugsOf(ANT_LION), sim = this;
	var free = [0, 1].filter(function(half){
		return !lions.some(function(lion){ return (xOf(lion.at) >= W / 2 ? 1 : 0) === half; });
	});
	for(var tries = 0; tries < 200 && free.length; tries++){
		var x = 3 + this.pick(W / 2 - 5), y = 3 + this.pick(H - 6);
		var spots = free.map(function(half){ return y * W + (half ? W - 1 - x : x); });
		var clear = spots.every(function(tile){
			var boulder = false;
			sim.neighborTiles(tile, function(n){ if(sim.terrain[n] === Sim.BOULDER) boulder = true; });
			return !boulder && sim.passable(tile) &&	//where ants can get to
				!sim.entrances.some(function(e){ return apart(e.top, tile) < 7; }) &&
				!sim.ants.some(function(ant){ return apart(ant.at, tile) <= 2; });
		});
		if(!clear) continue;
		spots.forEach(function(tile){ sim.digPit(tile); });
		return;
	}
};

Sim.prototype.digPit = function(tile){
	for(var dy = -1; dy <= 1; dy++)
		for(var dx = -1; dx <= 1; dx++){
			var i = tile + dy * W + dx;
			this.clearFood(i);
			this.bare(i);
		}
	this.fields_stale = true;
	this.version.map++;
	return this.addBug(ANT_LION, tile);
};

//Never moves. Ants that walk into the pit slip down to it.
Sim.prototype.runAntLion = function(lion){
	if(lion.full){
		lion.full--;
		return;
	}
	if(this.now % 10)
		return;
	var sim = this, prey = null, dead = false;
	this.neighbors(lion.at, function(ant){
		if(ant.hp <= 0)
			return false;
		if(ant.at === lion.at){
			prey = ant;
		} else if(sim.random() < 0.25 && !sim.brave(ant)){
			ant.at = lion.at;
			ant.next = -1;
			ant.gone = 0;
			ant.path = null;
			if(ant.player !== null){
				ant.act = -1;
				sim.tell(ant.player, 'You slipped into an ant lion\'s trap. Run!');
			}
			prey = prey || ant;
		}
		return false;
	});
	if(prey && prey.at === lion.at){
		prey.hp -= ANT_LION_BITE * (0.5 + this.random());
		if(prey.hp <= 0){
			prey.hp = 1;
			this.kill(prey, 'eaten', 'The ant lion ate you!');
			lion.full = ANT_LION_FULL;
			dead = true;
		}
	}
	this.indexAnts();
	if(dead) this.bury();
};

//Ant lions are eaten on the spot, there is nothing to carry home.
Sim.prototype.antLionDies = function(lion){
	this.bugs.splice(this.bugs.indexOf(lion), 1);
	var sim = this, meals = [0, 0];
	this.neighbors(lion.at, function(ant){
		meals[ant.side]++;
		if(ant.player !== null) ant.energy = 100;
		return false;
	});
	var side = meals[1] > meals[0] ? 1 : 0;
	if(meals[side]){
		var colony = this.colonies[side];
		colony.health = Math.min(100, colony.health + 15);
		sim.say(side, 'Your ants killed the ant lion and ate it.');
	}
	this.lion_due = this.now + 180 * TPS;
};

//Who attacks a spider or an ant lion: nobody does that alone and by itself.
Sim.prototype.brave = function(ant){
	return ant.player !== null || ant.leader !== null || !!ant.alarmed;
};

//The creature an ant at its place can bite, if any.
Sim.prototype.preyFor = function(ant){
	if(under(ant.at) || ant.kind === Sim.QUEEN || ant.kind === Sim.BREEDER)
		return null;
	var brave = this.brave(ant), spider = this.spider;
	if(brave && spider && apart(ant.at, spider.at) <= 1)
		return spider;
	for(var i = 0; i < this.bugs.length; i++){
		var bug = this.bugs[i];
		if(bug.kind === SOW_BUG || apart(ant.at, bug.at) > 1)
			continue;
		if(brave && ant.player === null || ant.player !== null && ant.prey === bug)
			return bug;
		//Others leave a caterpillar alone now and then, or a few of them could
		//hang on to it forever.
		if(bug.kind === CATERPILLAR && (ant.player !== null || !ant.food && !ant.raiding && (this.now + ant.id * 37) % 500 < 340))
			return bug;
	}
	return null;
};

//a bug or the spider ran out of life
Sim.prototype.buryBugs = function(){
	if(this.spider && this.spider.hp <= 0)
		this.spiderDies();
	this.bugs.slice().forEach(function(bug){
		if(bug.hp > 0) return;
		if(bug.kind === CATERPILLAR) this.caterpillarDies(bug);
		else if(bug.kind === ANT_LION) this.antLionDies(bug);
	}, this);
};

/*
 * What comes from above, one thing at a time and never without a warning
 */

Sim.prototype.runEvent = function(){
	var event = this.event;
	if(!event){
		if(!this.experiment && this.now >= this.event_due){
			var luck = this.random();
			if(this.house) this.startEvent(luck < 0.5 ? 'feet' : 'spray');
			else this.startEvent(luck < 0.38 ? 'rain' : luck < 0.72 ? 'feet' : 'mower');
		}
		return;
	}
	if(this.now >= event.from) this['run' + event.kind[0].toUpperCase() + event.kind.slice(1)](event);
	if(this.now >= event.until){
		this.event = null;
		this.event_due = this.now + (75 + this.pick(80)) * TPS;
	}
};

//at: for the experiments, where it should happen
Sim.prototype.startEvent = function(kind, at){
	var event = {kind: kind, from: this.now + 7 * TPS, until: 0}, i, turned = this.random() < 0.5, back = this.random() < 0.5;
	if(kind === 'rain'){
		event.until = event.from + (30 + this.pick(20)) * TPS;
		event.depth = Sim.DEEP - this.pick(5);
		this.sayAll('Dark clouds... It is going to rain. The deep parts of the nests will flood.');
	} else if(kind === 'feet'){
		//somebody walks across, left foot, right foot
		event.steps = [];		//x and y of the top left tile, and when it is down
		event.turned = turned;	//walking left or right, instead of up or down
		event.back = back;
		var across = turned ? H : W, along = turned ? W : H, lane = 5 + this.pick(across - 10);
		var stride = FOOT_H - 3, count = Math.ceil(along / stride) + 1;
		if(at !== undefined){
			event.from = this.now + SHADOW;
			event.steps.push([xOf(at) - (turned ? FOOT_H : FOOT_W) / 2 | 0, yOf(at) - (turned ? FOOT_W : FOOT_H) / 2 | 0, event.from]);
		} else {
			for(i = 0; i < count; i++){
				var far = (back ? count - 1 - i : i) * stride - 4 + this.pick(3), beside = lane + (i % 2 ? 1 : -FOOT_W);
				event.steps.push([turned ? far : beside, turned ? beside : far, event.from + i * STEP_TICKS]);
			}
			this.sayAll('You hear footsteps. Get underground!');
		}
		event.until = event.steps[event.steps.length - 1][2] + FOOT_DOWN;
	} else if(kind === 'mower'){
		event.lanes = [];		//first row
		var row = at !== undefined ? yOf(at) - MOWER_W / 2 : this.pick(MOWER_W);
		for(i = at !== undefined ? 1 : 2 + this.pick(2); i > 0; i--){
			event.lanes.push(Math.max(0, Math.min(H - MOWER_W, row)));
			row = (row + MOWER_W) % (H - MOWER_W / 2);
		}
		event.back = back;
		event.lane_ticks = Math.ceil((W + 2 * MOWER_LENGTH) / MOWER_SPEED) + TPS;
		event.until = event.from + event.lanes.length * event.lane_ticks;
		this.sayAll('You hear a lawn mower. Get underground!');
	} else if(kind === 'spray'){
		event.from = this.now + 3 * TPS;
		event.until = event.from + 4 * TPS;
		event.at = at !== undefined ? at : (4 + this.pick(H - 8)) * W + 6 + this.pick(W - 12);
		event.radius = at !== undefined ? 3 : SPRAY_RADIUS;
		if(at !== undefined) event.from = this.now;
		else this.sayAll('Pssssst... Somebody has bug spray. Get underground!');
	} else {
		return;
	}
	this.event = event;
};

//Washes the scents away. The water in the nests follows, see runWater.
Sim.prototype.runRain = function(){
	if(this.now % TPS)
		return;
	this.colonies.forEach(function(colony){
		for(var i = 0; i < LAYER; i++){
			colony.trail[i] *= 0.75;
			colony.alarm[i] *= 0.75;
		}
	});
};

//Everything of an ant's size in an area dies. chance: for each of them
Sim.prototype.squash = function(hit, chance, text){
	var dead = false;
	this.ants.forEach(function(ant){
		if(under(ant.at) || !hit(xOf(ant.at), yOf(ant.at)) || this.random() >= chance)
			return;
		this.kill(ant, 'killed', text);
		dead = true;
	}, this);
	if(dead) this.bury();
};

Sim.prototype.runFeet = function(event){
	event.steps.forEach(function(step){
		//deadly for as long as it stands there
		if(this.now < step[2] || this.now >= step[2] + FOOT_DOWN)
			return;
		var w = event.turned ? FOOT_H : FOOT_W, h = event.turned ? FOOT_W : FOOT_H;
		this.squash(function(x, y){
			return x >= step[0] && x < step[0] + w && y >= step[1] && y < step[1] + h;
		}, 1, 'A foot squashed you. Flat.');
	}, this);
};

//where the mower is: [first column, first row, goes back], or null
Sim.mowerAt = function(event, now){
	var passed = now - event.from, lane = Math.floor(passed / event.lane_ticks);
	if(passed < 0 || lane >= event.lanes.length)
		return null;
	var x = (passed % event.lane_ticks) * MOWER_SPEED - MOWER_LENGTH, back = event.back !== (lane % 2 === 1);
	return [back ? W - MOWER_LENGTH - x : x, event.lanes[lane], back];
};

Sim.prototype.runMower = function(event){
	var mower = Sim.mowerAt(event, this.now);
	if(!mower)
		return;
	this.squash(function(x, y){
		return x + 1 > mower[0] && x < mower[0] + MOWER_LENGTH && y >= mower[1] && y < mower[1] + MOWER_W;
	}, 1, 'The lawn mower blew you across the yard, never to be heard from again.');
};

Sim.prototype.runSpray = function(event){
	if(this.now % 10)
		return;
	var cx = xOf(event.at), cy = yOf(event.at), r = event.radius;
	this.squash(function(x, y){
		return (x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r;
	}, 0.35, 'The bug spray got you.');
};

/*
 * Water in the nests. Ants and brood must get to dry ground or they drown.
 */

//more: also this many rows above the water
Sim.prototype.wet = function(tile, more){
	return this.water > 0 && yOf(tile) >= 2 * H - this.water - (more || 0);
};

Sim.prototype.runWater = function(){
	var event = this.event, raining = event && event.kind === 'rain' && this.now >= event.from;
	if(this.now % RISE === 0){
		if(raining) this.water = Math.min(event.depth, this.water + 1);
		else if(this.water) this.water--;
	}
	if(!this.water || this.now % 10)
		return;
	var dead = false, sim = this;
	this.ants.forEach(function(ant){
		if(!sim.wet(ant.at)) return;
		var most = Sim.HP[ant.kind];
		ant.hp -= most * (ant.kind === Sim.QUEEN ? 0.04 : 0.08);
		if(ant.player !== null && sim.now % (3 * TPS) < 10)
			sim.tell(ant.player, 'Water! Climb up, or you will drown.');
		if(ant.hp <= 0){
			ant.hp = 1;
			sim.kill(ant, 'expired', 'You drowned.');
			dead = true;
		}
	});
	this.colonies.forEach(function(colony){
		for(var i = colony.brood.length - 1; i >= 0; i--){
			var egg = colony.brood[i];
			if(!sim.wet(egg.tile) || egg.by) continue;
			//ants nearby carry it up
			var helped = sim.crowd(egg.tile), best = egg.tile;
			for(var d = 0; helped && d < 8; d++){
				var n = sim.step(egg.tile, d);
				if(n >= 0 && colony.exit[n] >= 0 && colony.exit[n] < colony.exit[best]) best = n;
			}
			egg.tile = best;
			egg.wet = (egg.wet || 0) + 1;
			if(egg.wet > 14) colony.brood.splice(i, 1);
		}
	});
	if(dead) this.bury();
};

})(typeof module !== 'undefined' && module.exports ? require('./Sim.js') : window.Sim);
