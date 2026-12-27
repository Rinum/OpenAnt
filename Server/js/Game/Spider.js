/*
 * How the spider looks and walks. Its head is the face on the team's button, seen
 * from above with the fangs in front. The rest is made to go with it, dot by dot:
 * a hairy body, and eight legs of which four stand while the other four step.
 */
(function(root){

var SIZE = 128, STEPS = 10, STRIDE = 46;		//pixels it goes while every leg makes one step
var HEAD = 15;		//from the middle of the spider to the middle of its head

//the browns of the team's picture, from dark to light
var BROWN = [[20, 12, 5], [38, 24, 10], [56, 36, 17], [78, 55, 32], [104, 80, 54], [136, 112, 84]], LINE = [9, 6, 3];

//where every leg is attached, its knee, its foot: forward and sideways
var LEGS = [
	[[19, 8], [32, 23], [48, 21]],
	[[15, 10], [23, 30], [25, 47]],
	[[10, 10], [3, 30], [-10, 47]],
	[[6, 8], [-9, 27], [-38, 36]]
], REACH = STRIDE / 4;

var Spider = {}, head = null, trunks = {}, frames = {}, scrap = null;

function canvasOf(w, h){
	var canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	return canvas;
}

function mix(n){
	n = Math.imul(n ^ n >>> 15, 2246822519);
	n = Math.imul(n ^ n >>> 13, 3266489917);
	return ((n ^ n >>> 16) >>> 0) / 4294967296;
}

Spider.prepare = function(image){ head = image; };

function paint(context, dots){
	var pixels = context.createImageData(SIZE, SIZE);
	for(var i = 0; i < dots.length; i++){
		if(!dots[i]) continue;
		for(var k = 0; k < 3; k++) pixels.data[i * 4 + k] = dots[i][k];
		pixels.data[i * 4 + 3] = 255;
	}
	context.putImageData(pixels, 0, 0);
}

//The hind part and the head. They look the same at every step.
function trunk(heading){
	if(trunks[heading]) return trunks[heading];
	var canvas = trunks[heading] = canvasOf(SIZE, SIZE), c = canvas.getContext('2d'), dots = new Array(SIZE * SIZE).fill(null);
	var turn = heading * Math.PI / 8, sin = Math.sin(turn), cos = Math.cos(turn);
	for(var y = 0; y < SIZE; y++)
		for(var x = 0; x < SIZE; x++){
			var dx = x + 0.5 - SIZE / 2, dy = y + 0.5 - SIZE / 2, u = dx * sin - dy * cos, v = dx * cos + dy * sin;
			//the waist
			if(u > -6 && u < 4 && Math.abs(v) < 5) dots[y * SIZE + x] = Math.abs(v) > 3.6 ? LINE : BROWN[1];
			var back = -19 - u, wide = 17.5 + back * 0.12, a = back / 21, b = v / wide, far = Math.sqrt(a * a + b * b);
			//hair: streaks that run to the back, and an edge that is not smooth
			var hair = mix(Math.round(v / (0.35 + Math.sqrt(Math.max(0, 1 - a * a))) * 1.1) * 71 + Math.floor((back + 30) / 7) * 1009);
			if(far > 1 + (mix(Math.round(Math.atan2(b, a) * 21) + 500) - 0.45) * 0.11) continue;
			if(far > 0.93){
				dots[y * SIZE + x] = LINE;
				continue;
			}
			//the light comes from the top left, as on everything else
			var light = 0.62 * Math.sqrt(1 - far * far) - 0.42 * (dx + 19 * sin) / 21 - 0.5 * (dy - 19 * cos) / 21;
			var tone = 1.2 + light * 2.6 + (hair - 0.5) * 1.7;
			//a dark line along its back, with pale marks on both sides
			var side = Math.abs(v), mark = (back + 30 - side * 0.9) % 9;
			if(side < 1.6) tone -= 1.3;
			else if(side < 10 && back > -14 && back < 15 && mark < 2.6) tone += 1.5;
			dots[y * SIZE + x] = BROWN[Math.max(0, Math.min(5, Math.round(tone)))];
		}
	paint(c, dots);
	//the picture looks down: turned around, that is forward
	c.imageSmoothingEnabled = false;
	c.translate(SIZE / 2, SIZE / 2);
	c.rotate(turn + Math.PI);
	c.drawImage(head, -Math.floor(head.width / 2), HEAD - 13);
	return canvas;
}

function legs(heading, step){
	var dots = new Array(SIZE * SIZE).fill(null), turn = heading * Math.PI / 8, sin = Math.sin(turn), cos = Math.cos(turn);
	function disc(at, radius, color){
		var x = SIZE / 2 + at[0] * sin + at[1] * cos, y = SIZE / 2 - at[0] * cos + at[1] * sin;
		for(var py = Math.floor(y - radius); py <= y + radius; py++)
			for(var px = Math.floor(x - radius); px <= x + radius; px++){
				var dx = px + 0.5 - x, dy = py + 0.5 - y;
				if(dx * dx + dy * dy > radius * radius || px < 0 || py < 0 || px >= SIZE || py >= SIZE) continue;
				dots[py * SIZE + px] = typeof color === 'number' ? BROWN[Math.max(0, Math.min(5, color + (dx + dy < -0.7 ? 1 : dx + dy > 1.1 ? -1 : 0)))] : color;
			}
	}
	//all outlines first, or they would cut the legs that cross
	for(var pass = 0; pass < 2; pass++)
		LEGS.forEach(function(leg, n){
			for(var side = -1; side <= 1; side += 2){
				var part = (step / STEPS + (n + (side > 0 ? 1 : 0)) % 2 / 2 + n * 0.06) % 1, swing = part < 0.5 ? 1 - 4 * part : 4 * part - 3;
				var lift = part < 0.5 ? 0 : Math.sin((part - 0.5) * 2 * Math.PI) * 4;		//a leg in the air is drawn in a bit
				var knee = [leg[1][0] + swing * REACH * 0.45, (leg[1][1] - lift * 0.3) * side], foot = [leg[2][0] + swing * REACH, (leg[2][1] - lift) * side];
				var from = [leg[0][0], leg[0][1] * side], length = 34;
				for(var i = 0; i <= 2 * length; i++){
					var low = i > length, k = (i - (low ? length : 0)) / length, a = low ? knee : from, b = low ? foot : knee;
					var at = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], thick = low ? 2.3 - 1.3 * k : 2.9 - 0.5 * k;
					if(!pass){
						disc(at, thick + 1, LINE);
						//hairs stand out
						if(i % 5 === 2 && k < 0.85) disc([at[0] + (i % 2 ? 1 : -1) * (thick + 1.4), at[1] + side * (thick * 0.4)], 0.7, LINE);
					} else {
						//darker at the joints, with a pale ring
						disc(at, thick, k > 0.86 && !low || low && k < 0.08 ? 1 : low && k > 0.36 && k < 0.5 || !low && k > 0.5 && k < 0.62 ? 4 : low && k > 0.8 ? 1 : 2);
					}
				}
			}
		});
	return dots;
}

//one step in one direction, made when it is first needed
function frame(heading, step){
	var key = heading * STEPS + step;
	if(frames[key]) return frames[key];
	var canvas = frames[key] = canvasOf(SIZE, SIZE), c = canvas.getContext('2d');
	scrap = scrap || canvasOf(SIZE, SIZE);
	var s = scrap.getContext('2d');
	s.globalCompositeOperation = 'source-over';
	paint(s, legs(heading, step));
	s.drawImage(trunk(heading), 0, 0);
	//its shadow is all of it in black, a bit to the side
	c.drawImage(scrap, 3, 4);
	c.globalCompositeOperation = 'source-in';
	c.fillStyle = 'rgba(0,0,0,0.3)';
	c.fillRect(0, 0, SIZE, SIZE);
	c.globalCompositeOperation = 'source-over';
	c.drawImage(scrap, 0, 0);
	return canvas;
}

Spider.draw = function(c, spider, x, y){
	var heading = Math.round(Ants.angle(spider) * 8 / Math.PI) & 15, step = Math.floor((spider.walked || 0) / STRIDE * STEPS) % STEPS;
	c.drawImage(frame(heading, step), x - SIZE / 2, y - SIZE / 2);
};

root.Spider = Spider;

})(this);
