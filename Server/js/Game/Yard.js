/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * The full game: the whole backyard and the house, 192 patches of ground. One
 * of them is played, see Sim.js. The colonies on the others live on by
 * themselves, in numbers only. Young queens fly out to start new colonies. You
 * win when no red ants are left and most of the house is yours, which drives
 * the humans out.
 *
 *	var yard = new Yard({seed: 1, level: 1});
 *	yard.sim.addPlayer('me', Sim.BLACK, 'You');
 *	yard.tick();						//instead of sim.tick()
 */
(function(root){

var Sim = typeof module !== 'undefined' && module.exports ? require('./Sim.js') : root.Sim;

var COLUMNS = 16, ROWS = 12, PATCHES = COLUMNS * ROWS;
var HOUSE_X = 9, HOUSE_ROWS = 7;	//the top right corner, 49 patches
var HOUSE_WIN = 0.7;				//the humans leave when this much is taken
var STEP = 5 * Sim.TPS;				//the others are worked out every five seconds
var FLIGHT = 3;						//patches a young queen can fly
var FULL = 100;						//ants a patch can feed
var SETTLERS = 12;					//what a young queen has soon after she lands
var CROWDED = 55;					//a colony this big sends ants and queens to its neighbors
var BLACK = 0, RED = 1;

function Yard(options){
	options = options || {};
	this.level = options.level || 1;
	this.seed = (options.seed === undefined ? Math.floor(Math.random() * 4294967296) : options.seed) >>> 0;
	this.automatic = true;		//new queens find a place by themselves
	this.queens = 0;			//waiting to be placed
	this.patches = [];			//[black ants, red ants]
	for(var i = 0; i < PATCHES; i++) this.patches.push([0, 0]);
	this.active = 9 * COLUMNS + 2;
	this.clock = 0;
	this.over = false;
	this.won = false;
	this.lost = false;			//the colony that was played is gone
	this.news = [];				//what happened, for the player

	//red ants: some in the yard, some already in the house
	for(var n = 0; n < 7; n++){
		var spots = this.where(function(p){
			return Yard.inHouse(p) === (n < 2) && this.distance(p, this.active) > 3 && !this.patches[p][RED];
		});
		this.patches[spots[this.pick(spots.length)]][RED] = 25 + this.pick(30);
	}
	this.patches[this.active] = [1, 10];
	this.sim = new Sim({seed: this.pick(4294967296), level: this.level, campaign: true, landing: true, red: 10});
}

Yard.prototype.random = Sim.prototype.random;
Yard.prototype.pick = Sim.prototype.pick;

Yard.inHouse = function(p){
	return p % COLUMNS >= HOUSE_X && Math.floor(p / COLUMNS) < HOUSE_ROWS;
};

Yard.prototype.distance = function(a, b){
	return Math.max(Math.abs(a % COLUMNS - b % COLUMNS), Math.abs(Math.floor(a / COLUMNS) - Math.floor(b / COLUMNS)));
};

//the patches for which test(patch) is true
Yard.prototype.where = function(test){
	var out = [];
	for(var i = 0; i < PATCHES; i++)
		if(test.call(this, i)) out.push(i);
	return out;
};

//the patches left, right, above and below
Yard.prototype.beside = function(p){
	return this.where(function(q){
		return Math.abs(p % COLUMNS - q % COLUMNS) + Math.abs(Math.floor(p / COLUMNS) - Math.floor(q / COLUMNS)) === 1;
	});
};

//Whose patch it is: 0 black, 1 red, 2 both are there, -1 nobody
Yard.prototype.owner = function(p){
	var ants = this.patches[p];
	return ants[BLACK] >= 1 ? (ants[RED] >= 1 ? 2 : BLACK) : ants[RED] >= 1 ? RED : -1;
};

Yard.prototype.count = function(){
	var out = {black: 0, red: 0, house: 0, house_size: 0};
	for(var p = 0; p < PATCHES; p++){
		var black = this.patches[p][BLACK] >= 1;
		if(black) out.black++;
		if(this.patches[p][RED] >= 1) out.red++;
		if(Yard.inHouse(p)){
			out.house_size++;
			if(black && this.patches[p][RED] < 1) out.house++;
		}
	}
	return out;
};

Yard.prototype.tick = function(){
	if(this.over || this.lost)
		return;
	this.sim.tick();
	if(this.sim.over){		//the black queen is dead
		this.patches[this.active][BLACK] = 0;
		this.queens = 0;
		this.lost = true;
		this.check();
		return;
	}
	if(++this.clock % STEP)
		return;
	this.sync();
	this.step();
	this.check();
};

//the numbers of the patch that is played
Yard.prototype.sync = function(){
	var sim = this.sim, ants = this.patches[this.active];
	if(sim.over)
		return;
	ants[BLACK] = Math.max(1, sim.count(BLACK));
	ants[RED] = sim.colonies[RED].queen ? Math.max(1, sim.count(RED)) : 0;
};

//Five seconds in the life of all the other patches.
Yard.prototype.step = function(){
	var next = [], p, s, yard = this, count = this.count();
	//The colonies of whoever rules the yard get help from everywhere. Without
	//this the last of the others would hold out forever.
	var rule = 0.8 * (count.black - count.red) / Math.max(1, count.black + count.red);
	for(p = 0; p < PATCHES; p++){
		var ants = this.patches[p].slice();
		next.push(ants);
		if(p === this.active || ants[0] < 1 && ants[1] < 1)
			continue;
		//colonies grow, more slowly as food gets scarce
		var room = 1 - (ants[0] + ants[1]) / FULL;
		for(s = 0; s < 2; s++)
			if(ants[s] >= 1) ants[s] += Math.max(-0.01, 0.022 * room) * ants[s] * (s === RED ? 0.75 + 0.25 * this.level : 1);
		//where both are, they fight. Friends next door help.
		if(ants[0] >= 1 && ants[1] >= 1){
			var help = [1 + rule, 1 - rule];
			this.beside(p).forEach(function(q){
				for(var s = 0; s < 2; s++)
					if(yard.patches[q][s] > CROWDED) help[s] += 0.25;
			});
			var black = ants[0] * help[0], red = ants[1] * help[1] * (0.8 + 0.2 * this.level);
			ants[0] -= red * 0.05 * (0.5 + this.random());
			ants[1] -= black * 0.05 * (0.5 + this.random());
		}
		for(s = 0; s < 2; s++)
			if(ants[s] < 1) ants[s] = 0;
	}
	for(p = 0; p < PATCHES; p++)
		if(p !== this.active) this.patches[p] = next[p];
	for(p = 0; p < PATCHES; p++)
		for(s = 0; s < 2; s++){
			var home = this.patches[p];
			if(home[s] <= CROWDED || home[1 - s] >= 1 || p === this.active && s === BLACK)
				continue;
			//a big colony marches into an enemy patch next door
			if(this.random() < 0.05){
				var targets = this.beside(p).filter(function(q){ return q !== yard.active && yard.patches[q][1 - s] >= 1; });
				if(targets.length){
					var target = targets[this.pick(targets.length)], sent = home[s] * 0.35;
					home[s] -= sent;
					this.patches[target][s] += sent;
					continue;
				}
			}
			//or sends a young queen
			if(this.random() < (s === RED ? 0.0035 * this.level : this.automatic ? 0.006 : 0)){
				var free = this.landingPlaces(p, s).filter(function(q){ return q !== yard.active; });
				if(free.length){
					home[s] -= 20;
					this.settle(free[this.pick(free.length)], s);
				}
			}
		}
};

//where queens of a side from patch p can start a colony
Yard.prototype.landingPlaces = function(p, side){
	return this.where(function(q){
		return q !== p && this.distance(p, q) <= FLIGHT && this.patches[q][side] < 1;
	});
};

Yard.prototype.settle = function(p, side){
	this.patches[p][side] = SETTLERS;
};

Yard.prototype.check = function(){
	var count = this.count();
	if(!count.black && !this.queens){
		this.over = true;
		this.won = false;
	} else if(!count.red && count.house >= Math.ceil(HOUSE_WIN * count.house_size)){
		this.over = true;
		this.won = true;
	}
};

/*
 * The mating flight
 */

Yard.prototype.breeders = function(){
	var out = {males: 0, queens: 0};
	this.sim.ants.forEach(function(ant){
		if(ant.side === BLACK && ant.kind === Sim.BREEDER && ant.player === null) out[ant.id % 2 ? 'males' : 'queens']++;
	});
	return out;
};

//All breeders of the patch fly. Birds eat some; the others come down as queens
//that can start a colony. Returns how many.
Yard.prototype.fly = function(){
	var breeders = this.breeders(), queens = Math.min(breeders.queens, breeders.males * 3), landed = 0, yard = this;
	if(!queens)
		return 0;
	for(var i = 0; i < queens; i++)
		if(this.random() < 0.8) landed++;
	landed = Math.max(1, landed);
	this.sim.ants = this.sim.ants.filter(function(ant){
		return !(ant.side === BLACK && ant.kind === Sim.BREEDER && ant.player === null);
	});
	this.sim.indexAnts();
	this.queens += landed;
	if(this.automatic)
		while(this.queens && this.landingPlaces(this.active, BLACK).length){
			//empty ground first, and towards the house
			var places = this.landingPlaces(this.active, BLACK), best = places.filter(function(p){ return yard.owner(p) < 0; });
			best = best.length ? best : places;
			best.sort(function(a, b){ return yard.wish(b) - yard.wish(a); });
			this.place(best[this.pick(Math.min(4, best.length))]);
		}
	return landed;
};

//how much the ants would like a patch: closer to the house is better
Yard.prototype.wish = function(p){
	return (Yard.inHouse(p) ? 20 : 0) + p % COLUMNS - Math.floor(p / COLUMNS);
};

Yard.prototype.place = function(p){
	if(!this.queens || this.landingPlaces(this.active, BLACK).indexOf(p) < 0)
		return false;
	this.queens--;
	this.settle(p, BLACK);
	return true;
};

//Goes on playing on another patch, where there is a black colony.
Yard.prototype.enter = function(p){
	if(this.over || p === this.active && !this.lost || this.patches[p][BLACK] < 1)
		return false;
	if(!this.lost) this.sync();
	this.queens = 0;		//those that were not placed are eaten by birds
	this.active = p;
	this.lost = false;
	var ants = this.patches[p], red = Math.round(ants[RED]);
	this.sim = new Sim({
		seed: this.pick(4294967296), level: this.level, campaign: true, house: Yard.inHouse(p),
		black: Math.max(4, Math.min(95, Math.round(ants[BLACK]))), red: red ? Math.max(4, Math.min(95, red)) : 0
	});
	return true;
};

/*
 * Saving
 */

var SAVED = ['level', 'seed', 'automatic', 'queens', 'active', 'clock', 'over', 'won', 'lost'];

Yard.prototype.save = function(){
	var out = {}, yard = this;
	SAVED.forEach(function(key){ out[key] = yard[key]; });
	out.patches = this.patches.map(function(ants){ return ants.map(function(n){ return Math.round(n * 10) / 10; }); });
	out.sim = this.sim.save();
	return out;
};

Yard.load = function(data){
	var yard = Object.create(Yard.prototype);
	SAVED.forEach(function(key){ yard[key] = data[key]; });
	yard.patches = data.patches.map(function(ants){ return ants.slice(); });
	yard.news = [];
	yard.sim = Sim.load(data.sim);
	return yard;
};

Yard.COLUMNS = COLUMNS;
Yard.ROWS = ROWS;
Yard.HOUSE_X = HOUSE_X;
Yard.HOUSE_ROWS = HOUSE_ROWS;
Yard.HOUSE_WIN = HOUSE_WIN;
Yard.FULL = FULL;

if(typeof module !== 'undefined' && module.exports)
	module.exports = Yard;
else
	root.Yard = Yard;

})(this);
