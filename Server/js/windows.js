/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * The logo, the graphs with the score, and the map of the yard for full games.
 * The rest of the page is in openant.js.
 */

/*
 * The logo: letters of dug earth, with ants on top
 */

function drawLogo(canvas, images){
	var LETTERS = {
		O: ['01110', '11011', '11011', '11011', '11011', '11011', '01110'],
		P: ['11110', '11011', '11011', '11110', '11000', '11000', '11000'],
		E: ['11111', '11000', '11000', '11110', '11000', '11000', '11111'],
		N: ['11011', '11111', '11111', '11111', '11111', '11011', '11011'],
		A: ['01110', '11011', '11011', '11111', '11011', '11011', '11011'],
		T: ['11111', '01110', '01110', '01110', '01110', '01110', '01110']
	};
	var c = canvas.getContext('2d'), size = 6, left = 14, top = 26;
	function letters(dx, dy, color){
		var x = left;
		'OPEN ANT'.split('').forEach(function(letter){
			if(letter === ' '){
				x += 2 * size;
				return;
			}
			LETTERS[letter].forEach(function(row, y){
				for(var i = 0; i < 5; i++)
					if(row[i] === '1'){
						c.fillStyle = color(y, i);
						c.fillRect(x + i * size + dx, top + y * size + dy, size, size);
					}
			});
			x += 6 * size;
		});
	}
	[[-2, 0], [2, 0], [0, -2], [0, 2], [3, 4]].forEach(function(d){ letters(d[0], d[1], function(){ return '#2a1608'; }); });
	letters(0, 0, function(y, i){ return ['#8fb84a', '#6d8f35', '#b98a4a', '#a87838', '#96682c', '#825620', '#6e4616'][y] || i; });
	c.imageSmoothingEnabled = false;
	//facing right in the sheets: third picture of the first row
	c.drawImage(images.black, 64, 0, 32, 32, 40, -4, 32, 32);
	c.drawImage(images.yellow, 64, 0, 32, 32, 150, -9, 40, 40);
	c.drawImage(images.red, 96, 0, 32, 32, 226, -4, 32, 32);
	Food.drawBite(c, 193, 12);
}

/*
 * Graphs and score
 */

var GRAPHS = {ants: 'Ants', food: 'Pieces of food in store', health: 'Health of the colony, in percent'};
var LINES = ['#1f1f1f', '#cc2222'], SIDES = ['Black', 'Red'];

GameController.prototype.record = function(snapshot){
	var both = snapshot.colonies, history = this.history;
	history.push({
		tick: snapshot.tick,
		ants: both.map(function(c){ return c.workers + c.soldiers + c.breeders; }),
		food: both.map(function(c){ return c.food; }),
		health: both.map(function(c){ return c.health; })
	});
	this.stats = snapshot.stats;
	//a very long game: every second point will do
	if(history.length > 1000)
		this.history = history.filter(function(point, i){ return i % 2 === 0 || i === history.length - 1; });
	if(!$('graphs').hidden) this.drawGraph();
};

GameController.prototype.bindGraphs = function(){
	var game = this, canvas = $('graph');
	this.graph = 'ants';
	$('graphs_button').addEventListener('click', function(){
		$('graphs').hidden = false;
		game.drawGraph();
	});
	$('graphs_close').addEventListener('click', function(){ $('graphs').hidden = true; });
	Array.prototype.forEach.call(document.querySelectorAll('#graph_choice button'), function(button){
		button.addEventListener('click', function(){
			game.graph = button.getAttribute('data-graph');
			game.drawGraph();
		});
	});
	function point(event){
		var box = canvas.getBoundingClientRect();
		game.drawGraph((event.clientX - box.left) / box.width * canvas.width);
	}
	canvas.addEventListener('pointermove', point);
	canvas.addEventListener('pointerdown', point);
	canvas.addEventListener('pointerleave', function(){ game.drawGraph(); });
};

//pointer: where the mouse is, in pixels of the canvas
GameController.prototype.drawGraph = function(pointer){
	var canvas = $('graph'), c = canvas.getContext('2d'), kind = this.graph, points = this.history;
	if(canvas.clientWidth) canvas.width = canvas.clientWidth;	//letters keep their size on a phone
	Array.prototype.forEach.call(document.querySelectorAll('#graph_choice button'), function(button){
		button.classList.toggle('on', button.getAttribute('data-graph') === kind);
	});
	var x0 = 40, x1 = canvas.width - 74, y0 = 26, y1 = canvas.height - 26;
	c.fillStyle = '#fcfcfb';
	c.fillRect(0, 0, canvas.width, canvas.height);
	c.font = 'bold 12px Arial, sans-serif';
	c.textAlign = 'left';
	c.fillStyle = '#222';
	c.fillText(GRAPHS[kind], x0, 14);
	c.font = '12px Arial, sans-serif';
	$('graph_text').textContent = points.length < 2 ? 'The game has only just begun. Come back in a moment.' : 'Point at the lines to see the numbers at that time.';
	this.drawTally();
	if(points.length < 2) return;

	var most = kind === 'health' ? 100 : 10, first = points[0].tick, last = points[points.length - 1].tick;
	points.forEach(function(p){ most = Math.max(most, p[kind][0], p[kind][1]); });
	var step = [5, 10, 20, 25, 50, 100, 200].filter(function(n){ return most / n <= 4; })[0] || 500;
	most = Math.ceil(most / step) * step;
	function px(tick){ return x0 + (x1 - x0) * (tick - first) / (last - first); }
	function py(value){ return y1 - (y1 - y0) * value / most; }
	function clock(tick){
		var s = Math.floor(tick / Sim.TPS);
		return Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + s % 60;
	}
	c.lineWidth = 1;
	for(var v = 0; v <= most; v += step){
		c.strokeStyle = v ? '#e4e3df' : '#9a9a94';
		c.beginPath();
		c.moveTo(x0, Math.round(py(v)) + 0.5);
		c.lineTo(x1, Math.round(py(v)) + 0.5);
		c.stroke();
		c.fillStyle = '#5a5a56';
		c.textAlign = 'right';
		c.fillText(v, x0 - 6, py(v) + 4);
	}
	c.textAlign = 'left';
	c.fillText(clock(first), x0, y1 + 18);
	c.textAlign = 'right';
	c.fillText(clock(last) + ' minutes', x1, y1 + 18);

	var ends = [0, 1].map(function(s){ return py(points[points.length - 1][kind][s]); });
	[0, 1].forEach(function(s){
		c.strokeStyle = LINES[s];
		c.lineWidth = 2;
		c.lineJoin = c.lineCap = 'round';
		c.beginPath();
		points.forEach(function(p, i){ c[i ? 'lineTo' : 'moveTo'](px(p.tick), py(p[kind][s])); });
		c.stroke();
		//the name at the end of the line, pushed apart when they meet
		var y = ends[s], gap = ends[s] - ends[1 - s];
		if(Math.abs(gap) < 15) y = (ends[0] + ends[1]) / 2 + (gap > 0 || gap === 0 && s ? 7.5 : -7.5);
		c.fillStyle = LINES[s];
		c.beginPath();
		c.arc(x1, ends[s], 4, 0, 2 * Math.PI);
		c.fill();
		c.fillRect(x1 + 9, y - 1, 8, 2);
		c.fillStyle = '#222';
		c.textAlign = 'left';
		c.fillText(SIDES[s] + ' ' + Math.round(points[points.length - 1][kind][s]), x1 + 20, y + 4);
	});

	if(pointer !== undefined && pointer >= x0 - 10 && pointer <= x1 + 10){
		var near = points[0];
		points.forEach(function(p){ if(Math.abs(px(p.tick) - pointer) < Math.abs(px(near.tick) - pointer)) near = p; });
		c.strokeStyle = '#8a8a84';
		c.lineWidth = 1;
		c.beginPath();
		c.moveTo(Math.round(px(near.tick)) + 0.5, y0);
		c.lineTo(Math.round(px(near.tick)) + 0.5, y1);
		c.stroke();
		[0, 1].forEach(function(s){
			c.beginPath();
			c.arc(px(near.tick), py(near[kind][s]), 4, 0, 2 * Math.PI);
			c.fillStyle = LINES[s];
			c.fill();
			c.strokeStyle = '#fcfcfb';
			c.lineWidth = 2;
			c.stroke();
		});
		$('graph_text').textContent = 'After ' + clock(near.tick) + ' minutes: black ' + Math.round(near[kind][0]) + ', red ' + Math.round(near[kind][1]) + '.';
	}
};

function share(part, whole){ return whole > 0 ? 100 * part / whole : null; }

//A score out of 100, and what it is made of. What has not happened yet does not count.
GameController.prototype.rate = function(){
	var now = this.view.now, all = this.stats, side = now ? now.side : 0;
	if(!now || !all || this.options && this.options.experiment) return null;
	var mine = all[side], theirs = all[1 - side];
	if(mine.seconds < 60 && !now.over) return null;
	var parts = [
		['Colony health, on average', share(mine.health / 100, mine.seconds)],
		['Your share of the food brought home', share(mine.gathered, mine.gathered + theirs.gathered)],
		['Eggs that hatched', share(mine.hatched, mine.laid)],
		['Your share of the fights won', share(mine.won, mine.won + theirs.won)]
	].filter(function(part){ return part[1] !== null; });
	if(!parts.length) return null;
	parts.forEach(function(part){ part[1] = Math.round(Math.min(100, part[1])); });
	var score = parts.reduce(function(sum, part){ return sum + part[1]; }, 0) / parts.length, levels = [40, 56, 70];
	if(this.yard){		//the land counts most
		var count = this.yard.count(), yard = share(count.black, this.yard.patches.length) || 0, house = share(count.house, count.house_size) || 0;
		score = 0.4 * yard + 0.5 * house + 0.1 * score;
		parts = [['Yard taken', Math.round(yard)], ['House taken', Math.round(house)], ['How this colony does', Math.round((score - 0.4 * yard - 0.5 * house) * 10)]];
		levels = [50, 70, 90];
	}
	score = Math.round(score);
	return {score: score, parts: parts, word: score >= levels[2] ? 'Great!' : score >= levels[1] ? 'Good.' : score >= levels[0] ? 'OK.' : ''};
};

//Nobody is told "Good" who has just lost.
GameController.prototype.scoreText = function(lost){
	var rating = this.rate(), yard = this.yard;
	if(!rating) return '';
	return 'Your score: ' + rating.score + ' out of 100' + (rating.word && !lost ? '. ' + rating.word : '') + '\n' +
		(yard ? 'It is made of:' : rating.parts.length > 1 ? 'It is the average of:' : 'So far it is only:') + rating.parts.map(function(part, i){
			return '\n' + part[0] + ' ' + part[1] + '%' + (yard ? [' (counts 40%)', ' (counts 50%)', ' (counts 10%)'][i] : '');
		}).join('');
};

GameController.prototype.drawTally = function(){
	var body = document.querySelector('#tally tbody'), now = this.view.now, all = this.stats;
	body.textContent = '';
	if(!now || !all) return;
	function row(name, values){
		var line = document.createElement('tr'), head = document.createElement('th');
		head.scope = 'row';
		head.textContent = name;
		line.appendChild(head);
		values.forEach(function(value){
			var cell = document.createElement('td');
			cell.textContent = value;
			line.appendChild(cell);
		});
		body.appendChild(line);
	}
	function each(key){ return all.map(function(stats){ return stats[key]; }); }
	row('Ants now', now.colonies.map(function(c){ return c.workers + c.soldiers + c.breeders; }));
	row('Food brought home', each('gathered'));
	row('Eggs laid', each('laid'));
	row('Eggs hatched', each('hatched'));
	row('Fights won', each('won'));
	row('Eaten by spiders and ant lions', each('eaten'));
	row('Killed by enemies and humans', each('killed'));
	row('Starved or drowned', each('expired'));
	$('score').textContent = this.scoreText() || (this.options && this.options.experiment ? '' : 'Your score comes when your nest is a minute old.');
};

/*
 * The yard of a full game
 */

var SQUARE = 32;

GameController.prototype.bindYard = function(){
	var game = this, map = $('yard_map');
	this.patch = -1;
	$('yard_button').addEventListener('click', function(){ game.openYard(); });
	$('yard_close').addEventListener('click', function(){ game.closeYard(); });
	$('automatic').addEventListener('change', function(){ if(game.yard) game.yard.automatic = this.checked; });
	$('mate').addEventListener('click', function(){
		var yard = game.yard, landed = yard.fly();
		if(!landed) return game.openYard('You need breeders of both kinds: males and young queens. Drag the second triangle towards Breeder.');
		game.openYard(yard.queens ? landed + (landed === 1 ? ' queen is' : ' queens are') + ' ready. Choose a marked patch for ' + (landed === 1 ? 'her' : 'each') + '.' :
			landed + (landed === 1 ? ' new colony was' : ' new colonies were') + ' started. Think of setting the second triangle back.');
	});
	$('go').addEventListener('click', function(){ game.goTo(game.patch); });
	function patchAt(event){
		var box = map.getBoundingClientRect();
		var x = Math.floor((event.clientX - box.left) / box.width * Yard.COLUMNS), y = Math.floor((event.clientY - box.top) / box.height * Yard.ROWS);
		return Math.max(0, Math.min(Yard.ROWS - 1, y)) * Yard.COLUMNS + Math.max(0, Math.min(Yard.COLUMNS - 1, x));
	}
	map.addEventListener('click', function(event){
		var p = patchAt(event), yard = game.yard;
		if(!yard) return;
		game.patch = p;
		if(yard.queens && yard.place(p))
			$('yard_text').textContent = yard.queens ? 'A new colony! ' + yard.queens + ' to go.' : 'All queens have found a place.';
		game.drawYard();
	});
	map.addEventListener('dblclick', function(event){ game.goTo(patchAt(event)); });
};

GameController.prototype.openYard = function(text){
	var yard = this.yard;
	if(!yard) return;
	if(!yard.lost) yard.sync();
	if($('yard').hidden) this.patch = yard.active;
	$('yard_text').textContent = text || 'Black patches are yours. Drive the red ants out, and take 70% of the house.';
	$('automatic').checked = yard.automatic;
	$('yard').hidden = false;
	this.drawYard();
};

GameController.prototype.closeYard = function(){
	if(this.yard && this.yard.lost)
		return this.openYard('This colony is lost. Choose another one of yours.');
	$('yard').hidden = true;
};

//goes on on another patch
GameController.prototype.goTo = function(p){
	var yard = this.yard;
	if(!yard || !yard.enter(p)) return;
	this.sim = yard.sim;
	this.sim.addPlayer('me', Sim.BLACK, 'You');
	this.seen = null;
	this.said = 0;
	this.history = [];
	this.view.follow = true;
	this.sim.command('me', {type: 'scent', on: this.view.show_scent});
	$('yard').hidden = true;
	$('messages').textContent = '';
	this.notice(this.sim.house ? 'You are in the house now. Watch out for feet and bug spray.' : 'You lead this colony now.');
	this.keep();
};

//every frame of a full game
GameController.prototype.followYard = function(){
	var yard = this.yard;
	if(yard.over && $('over').hidden){
		$('yard').hidden = true;
		$('over_title').textContent = yard.won ? 'You win!' : 'You lose';
		$('over_text').textContent = (yard.won ? 'The yard is yours, and the humans have moved out. ' : 'Your last colony is gone. ') + '\n' + this.scoreText(!yard.won);
		$('again').hidden = false;
		$('over').hidden = false;
		this.keep();
	} else if(yard.lost && !yard.over && $('yard').hidden){
		this.openYard('Your queen is dead, and this colony is lost. Choose another one of yours.');
	}
};

GameController.prototype.drawYard = function(){
	var canvas = $('yard_map'), c = canvas.getContext('2d'), yard = this.yard, columns = Yard.COLUMNS, rows = Yard.ROWS;
	var places = yard.queens ? yard.landingPlaces(yard.active, Sim.BLACK) : [], count = yard.count(), breeders = yard.breeders();
	for(var p = 0; p < yard.patches.length; p++){
		var x = p % columns * SQUARE, y = Math.floor(p / columns) * SQUARE, ants = yard.patches[p], owner = yard.owner(p), house = Yard.inHouse(p);
		//grass, or the floor of the house
		c.fillStyle = house ? ((p + Math.floor(p / columns)) % 2 ? '#d9d5c6' : '#c3c6bf') : ((p + Math.floor(p / columns)) % 2 ? '#5f8238' : '#587a33');
		c.fillRect(x, y, SQUARE, SQUARE);
		if(!house){
			c.fillStyle = '#78a046';
			for(var i = 0; i < 5; i++) c.fillRect(x + (p * 13 + i * 11) % 29, y + (p * 7 + i * 17) % 27, 2, 4);
		}
		if(owner >= 0){
			c.globalAlpha = 0.72;
			c.fillStyle = owner === 1 ? '#c8281e' : '#141414';
			c.fillRect(x + 2, y + 2, SQUARE - 4, SQUARE - 4);
			if(owner === 2){	//both: they fight for it
				c.fillStyle = '#c8281e';
				c.beginPath();
				c.moveTo(x + SQUARE - 2, y + 2);
				c.lineTo(x + SQUARE - 2, y + SQUARE - 2);
				c.lineTo(x + 2, y + SQUARE - 2);
				c.fill();
			}
			c.globalAlpha = 1;
			//how many there are
			for(var s = 0; s < 2; s++){
				var tall = Math.min(1, ants[s] / Yard.FULL) * (SQUARE - 10);
				if(!tall) continue;
				c.fillStyle = s ? '#ffb3a8' : '#f4efdc';
				c.fillRect(x + (s ? 18 : 8), y + SQUARE - 5 - tall, 6, tall);
			}
		}
		if(places.indexOf(p) >= 0){
			c.strokeStyle = '#ffe14d';
			c.lineWidth = 2;
			c.strokeRect(x + 3, y + 3, SQUARE - 6, SQUARE - 6);
		}
	}
	//the walls
	c.strokeStyle = '#6b2f1c';
	c.lineWidth = 5;
	c.strokeRect(Yard.HOUSE_X * SQUARE, -3, (columns - Yard.HOUSE_X) * SQUARE + 3, Yard.HOUSE_ROWS * SQUARE + 3);
	function frame(p, color){
		c.strokeStyle = color;
		c.lineWidth = 3;
		c.strokeRect(p % columns * SQUARE + 1.5, Math.floor(p / columns) * SQUARE + 1.5, SQUARE - 3, SQUARE - 3);
	}
	if(!yard.lost) frame(yard.active, '#ffe600');
	if(this.patch >= 0 && this.patch !== yard.active) frame(this.patch, '#fff');

	var chosen = this.patch, here = chosen >= 0 ? yard.patches[chosen] : [0, 0];
	$('yard_patch').textContent = 'Black colonies: ' + count.black + '. Red: ' + count.red + '. House: ' + count.house + ' of ' + count.house_size + ' (' +
		Math.ceil(Yard.HOUSE_WIN * count.house_size) + ' needed). ' +
		(chosen === yard.active && !yard.lost ? 'Yellow frame: you are here.' :
			(Yard.inHouse(chosen) ? 'This patch, in the house: ' : 'This patch: ') + (here[0] >= 1 || here[1] >= 1 ? Math.round(here[0]) + ' black and ' + Math.round(here[1]) + ' red ants.' : 'no ants.'));
	$('mate').textContent = 'Mating flight (' + breeders.queens + ' queens, ' + breeders.males + ' males)';
	$('mate').disabled = yard.lost || !!yard.queens;
	$('go').disabled = chosen < 0 || chosen === yard.active && !yard.lost || here[0] < 1;
};
