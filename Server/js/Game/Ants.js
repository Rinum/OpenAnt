/*
 * How ants look and walk. Their bodies are the team's own drawings, without the
 * legs. The legs and antennae are put in here, dot by dot, because those move:
 * ants walk on three legs at a time, the front and hind leg of one side with the
 * middle leg of the other, while the other three swing forward.
 */
(function(root){

var CELL = 32, STEPS = 8, CURLED = STEPS, FEELERS = 8;
var STRIDE = 17;		//pixels a worker goes while every leg makes one step
//from the direction numbers of the game to sixteenths of a turn, clockwise from north
var HEADINGS = [0, 8, 4, 12, 14, 2, 10, 6];
var SIZES = [];			//how much bigger than a worker, and how much bigger the head is on top of that

//Outline, then dark to light. In a dark tunnel black ants have a glow around them
//(rim), and legs that can be seen
var COLORS = {
	black: {line: [10, 9, 8], ramp: [[20, 19, 20], [30, 29, 32], [43, 42, 47], [66, 66, 74], [108, 109, 120]]},
	black_under: {line: [12, 11, 11], ramp: [[34, 32, 35], [48, 46, 51], [66, 65, 72], [96, 96, 106], [140, 141, 152]], rim: [150, 115, 75, 130], leg: [122, 98, 72]},
	red: {line: [74, 12, 8], ramp: [[132, 24, 16], [168, 34, 22], [200, 46, 30], [222, 78, 54], [242, 132, 100]]},
	yellow: {line: [26, 30, 22]},
	orange: {line: [60, 26, 8]}
};

var Ants = {}, source = null, strips = {};

function canvasOf(w, h){
	var canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	return canvas;
}

/*
 * Bodies
 */

//The yellow ant is the one with light and shade. Every kind is made from it.
Ants.prepare = function(image){
	SIZES[Sim.WORKER] = [1, 1];
	SIZES[Sim.SOLDIER] = [1.25, 1.22];
	SIZES[Sim.BREEDER] = [1.25, 1];
	SIZES[Sim.QUEEN] = [1, 1];		//shown twice as big
	var canvas = canvasOf(image.width, image.height), c = canvas.getContext('2d'), data;
	c.drawImage(image, 0, 0);
	try {
		data = c.getImageData(0, 0, image.width, image.height).data;
	} catch(e){
		return;			//opened as a file: the browser does not let us look. See Ants.ready
	}
	source = HEADINGS.map(function(heading, dir){ return body(data, image.width, dir % 4 * CELL, dir < 4 ? 0 : CELL); });
};

Ants.ready = function(){ return !!source; };

//One drawing without its legs: what is left when everything thin is taken away
function body(data, width, left, top){
	function solid(x, y){ return x >= 0 && y >= 0 && x < CELL && y < CELL && data[((top + y) * width + left + x) * 4 + 3] > 100; }
	function thick(x, y){
		for(var i = 0; i < 9; i++)
			if(!solid(x + i % 3, y + Math.floor(i / 3))) return false;
		return true;
	}
	var out = [];
	for(var y = 0; y < CELL; y++)
		for(var x = 0; x < CELL; x++){
			var keep = false, at = ((top + y) * width + left + x) * 4;
			for(var i = 0; i < 9 && !keep; i++) keep = thick(x - i % 3, y - Math.floor(i / 3));
			out.push(keep ? [data[at], data[at + 1], data[at + 2]] : null);
		}
	return out;
}

//The color of a body at a place seen from its middle. The straight ones all come
//from the ant that goes north, with the light on the left or on top.
function sample(heading, x, y){
	if(heading % 2){
		//between two drawings: turned a sixteenth from the slanted one
		var slanted = heading % 4 === 1 ? heading + 1 : heading - 1, turn = (slanted - heading) * Math.PI / 8;
		return sample(slanted, x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn));
	}
	var from = source[heading % 4 ? HEADINGS.indexOf(heading) : 0], sx = x, sy = y;
	if(heading === 8) sy = -y;
	if(heading === 4 || heading === 12){
		sx = y;
		sy = heading === 4 ? -x : x;
	}
	sx = Math.floor(sx + CELL / 2);
	sy = Math.floor(sy + CELL / 2);
	return sx < 0 || sy < 0 || sx >= CELL || sy >= CELL ? null : from[sy * CELL + sx];
}

function shade(color, name){
	var kind = COLORS[name], light = (color[0] * 0.4 + color[1] * 0.5 + color[2] * 0.1) / 255;
	if(light < 0.19) return kind.line;
	if(kind.ramp) return kind.ramp[Math.min(4, Math.max(0, Math.floor((light - 0.24) * 7.6)))];
	return name === 'orange' ? [Math.min(255, color[0] * 1.15 + 20), color[1] * 0.55, color[2] * 0.35] : color;
}

/*
 * Legs
 */

//Front, middle and hind: where the leg is attached and where the foot stands,
//forward from the middle of the ant, and how far the foot is to the side
var LEGS = [[4.4, 10, 8.6], [2.6, 1.6, 10.6], [1, -7, 9.4]], REACH = STRIDE / 4;

//A foot on the ground goes back just as fast as the ant goes forward, so it
//stays where it is
function foot(pair, side, step){
	var leg = LEGS[pair];
	if(step === CURLED) return [leg[0] + (1 - pair) * 2.5, 3.6];
	var part = (step / STEPS + ((pair + (side > 0 ? 1 : 0)) % 2) / 2) % 1;
	return part < 0.5 ? [leg[1] + REACH * (1 - 4 * part), leg[2]]
		: [leg[1] + REACH * (4 * part - 3), leg[2] - 1.6 * Math.sin((part - 0.5) * 2 * Math.PI)];
}

//Something to put dots on, with lines given in the ant's own directions
function Sheet(heading, scale){
	this.size = Math.ceil(CELL * scale * 1.25 / 2) * 2;
	this.dots = new Array(this.size * this.size).fill(null);
	this.scale = scale;
	this.cos = Math.cos(heading * Math.PI / 8);
	this.sin = Math.sin(heading * Math.PI / 8);
}

Sheet.prototype.dot = function(x, y, color){
	if(x >= 0 && y >= 0 && x < this.size && y < this.size) this.dots[y * this.size + x] = color;
};

Sheet.prototype.place = function(forward, side){
	forward *= this.scale;
	side *= this.scale;
	return [this.size / 2 - 0.5 + forward * this.sin + side * this.cos, this.size / 2 - 0.5 - forward * this.cos + side * this.sin];
};

Sheet.prototype.line = function(from, to, color){
	var a = this.place(from[0], from[1]).map(Math.round), b = this.place(to[0], to[1]).map(Math.round);
	var n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), 1);
	for(var i = 0; i <= n; i++) this.dot(Math.round(a[0] + (b[0] - a[0]) * i / n), Math.round(a[1] + (b[1] - a[1]) * i / n), color);
};

Sheet.prototype.legs = function(step, color){
	for(var pair = 0; pair < 3; pair++)
		for(var side = -1; side <= 1; side += 2){
			var hip = LEGS[pair][0], end = foot(pair, side, step), knee = [hip + (end[0] - hip) * 0.36, side * 6.4];
			this.line([hip, side * 1.5], knee, color);
			this.line(knee, [end[0], side * end[1]], color);
		}
};

Sheet.prototype.feelers = function(step, color){
	for(var side = -1; side <= 1; side += 2){
		var turn = step / FEELERS * 2 * Math.PI, wave = Math.sin(turn + side * 0.9), reach = Math.cos(turn + side);
		var elbow = [13.2 + reach * 0.4, side * (4.4 + wave * 0.6)];
		this.line([10.8, side * 2.4], elbow, color);
		this.line(elbow, [16.4 + reach, side * (4 + wave * 2)], color);
	}
};

Sheet.prototype.body = function(heading, name, head){
	var half = this.size / 2, line = COLORS[name].line;
	this.line([6, 0], [-4, 0], line);			//neck and waist
	for(var side = -1; side <= 1; side += 2)	//jaws
		this.line([11, side * 2 * head], [12.6 + (head - 1) * 6, side * 0.9], line);
	for(var y = 0; y < this.size; y++)
		for(var x = 0; x < this.size; x++){
			var dx = (x + 0.5 - half) / this.scale, dy = (y + 0.5 - half) / this.scale;
			var forward = dx * this.sin - dy * this.cos;
			if(forward > 5.6 && head !== 1){	//bigger from the back of the head on
				dx = 5.6 * this.sin + (dx - 5.6 * this.sin) / head;
				dy = -5.6 * this.cos + (dy + 5.6 * this.cos) / head;
			}
			var color = sample(heading, dx, dy);
			if(!color) continue;
			color = shade(color, name);
			//the rings of the abdomen
			if(color !== line && (Math.abs(forward + 7.5) < 0.5 || Math.abs(forward + 10.9) < 0.5))
				color = color.map(function(part){ return part * 0.74; });
			this.dot(x, y, color);
		}
};

Sheet.prototype.paint = function(context, left, trunk, rim){
	var n = this.size, pixels = context.createImageData(n, n), dots = this.dots, near = trunk.dots;
	for(var i = 0; i < n * n; i++){
		var x = i % n, color = dots[i];
		if(!color && rim && (x && near[i - 1] || x < n - 1 && near[i + 1] || near[i - n] || near[i + n])) color = rim;
		if(!color && !rim && x && dots[i - 2 * n - 1]) color = [0, 0, 0, 70];
		if(!color) continue;
		for(var k = 0; k < 4; k++) pixels.data[i * 4 + k] = k === 3 && color.length < 4 ? 255 : color[k];
	}
	context.putImageData(pixels, left, 0);
};

//All steps of an ant in one direction, and next to them its antennae. Made when
//it is first needed.
function strip(name, kind, heading){
	var key = name + kind + '.' + heading;
	if(strips[key]) return strips[key];
	var size = SIZES[kind], color = COLORS[name].leg || COLORS[name].line, canvas, context;
	var trunk = new Sheet(heading, size[0]);
	trunk.body(heading, name, size[1]);
	for(var i = 0; i <= STEPS + FEELERS; i++){
		var sheet = new Sheet(heading, size[0]);
		if(!canvas){
			canvas = canvasOf(sheet.size * (STEPS + FEELERS + 1), sheet.size);
			context = canvas.getContext('2d');
		}
		if(i <= STEPS){
			sheet.legs(i, color);
			trunk.dots.forEach(function(dot, k){ if(dot) sheet.dots[k] = dot; });
		} else {
			sheet.feelers(i - STEPS - 1, color);
		}
		sheet.paint(context, i * sheet.size, i <= STEPS ? trunk : sheet, i <= STEPS && COLORS[name].rim);
	}
	return strips[key] = canvas;
}

/*
 * Moving and drawing
 */

//Turns an ant, or the spider, at most so many sixteenths, and counts its steps
Ants.turn = function(ant, at, most){
	var goal = HEADINGS[ant.dir];
	if(ant.heading === undefined){
		ant.heading = goal;
		ant.walked = (ant.id || 0) * 5 % STRIDE;
	} else {
		var gone = Math.hypot(at[0] - ant.last[0], at[1] - ant.last[1]), left = ((goal - ant.heading) % 16 + 24) % 16 - 8;
		if(gone < 64) ant.walked += gone;
		ant.heading += Math.max(-most, Math.min(most, left));
	}
	ant.last = [at[0], at[1]];
};

//Keeps track of how an ant moves. at: where it is now, seconds: since the last
//picture. Turns it bit by bit, counts its steps, and returns where to draw it:
//ants do not walk on rails.
Ants.move = function(ant, at, seconds, narrow){
	Ants.turn(ant, at, seconds * 34);		//half a turn in a quarter of a second
	if(ant.kind === Sim.QUEEN) return at;
	var aside = (ant.id * 7 % 5 - 2) * 0.9 + Math.sin(ant.walked / 21 + ant.id) * 1.7, angle = Ants.angle(ant);
	if(narrow) aside *= 0.6;
	return [at[0] + Math.cos(angle) * aside, at[1] + Math.sin(angle) * aside];
};

//a new snapshot has new ants: what we know about the old one goes along
Ants.keep = function(ant, old){
	ant.heading = old.heading;
	ant.walked = old.walked;
	ant.last = old.last;
};

//clockwise from north
Ants.angle = function(ant){
	return (ant.heading === undefined ? HEADINGS[ant.dir] : ant.heading) * Math.PI / 8;
};

function show(c, sheet, frame, x, y, big){
	var size = sheet.height;
	c.drawImage(sheet, frame * size, 0, size, size, x - size * big / 2, y - size * big / 2, size * big, size * big);
}

Ants.draw = function(c, ant, name, x, y, time){
	var heading = Math.round(Ants.angle(ant) * 8 / Math.PI) & 15, big = ant.kind === Sim.QUEEN ? 2 : 1;
	var sheet = strip(name, ant.kind, heading);
	//in a fight the legs push and pull
	var steps = (ant.walked || 0) / (STRIDE * SIZES[ant.kind][0] * big) + (ant.fighting ? time / 260 : 0);
	show(c, sheet, Math.floor(steps * STEPS) % STEPS, x, y, big);
	//every ant feels around at its own pace, and more so when it walks
	var pace = time / (620 + ant.id * 37 % 400) + steps * 0.5 + ant.id * 0.37;
	show(c, sheet, STEPS + 1 + Math.floor(pace * FEELERS) % FEELERS, x, y, big);
};

//on its back, with its legs drawn in
Ants.drawDead = function(c, ant, name){
	show(c, strip(name, ant.kind, 4), CURLED, 0, 0, ant.kind === Sim.QUEEN ? 2 : 1);
};

root.Ants = Ants;

})(this);
