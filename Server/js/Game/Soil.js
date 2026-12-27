/*
 * The ground under the grass, and the tunnels in it. The rules know only square
 * tiles that are dug or not. Here they become burrows: every tunnel is a round
 * brush drawn from the middle of one dug tile to the next, so it is as wide on a
 * slant as it is straight on, and bends and rooms have round corners.
 */
(function(root){

var TILE = 32, SHEET = 8;		//the dirt repeats after so many tiles
var WIDE = 14.6;				//from the middle of a tunnel to its wall
var FILLET = 4.5;				//how much of a sharp corner between two tunnels is filled in

var Soil = {}, sheets = null, scrap = [], uneven = null;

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

//The team's tile over and over shows the same dots in rows. Turned over in the
//four ways that keep its fine checks in step, it does not.
function spread(image, stones){
	var canvas = canvasOf(SHEET * TILE, SHEET * TILE), c = canvas.getContext('2d'), n = 0;
	for(var y = 0; y < SHEET; y++)
		for(var x = 0; x < SHEET; x++){
			var way = Math.floor(mix(x * 131 + y * 7919 + 5) * 4), a = way & 1 ? 0 : 1, b = way & 1, flip = way & 2 ? -1 : 1;
			c.setTransform(a * flip, b * flip, b * flip, a * flip, (x + 0.5) * TILE, (y + 0.5) * TILE);
			c.drawImage(image, -TILE / 2, -TILE / 2, TILE, TILE);
		}
	c.setTransform(1, 0, 0, 1, 0, 0);
	for(; n < stones; n++){		//small ones, half in the dirt
		var sx = 8 + Math.floor(mix(n * 37 + 1) * (SHEET * TILE - 20)), sy = 8 + Math.floor(mix(n * 53 + 2) * (SHEET * TILE - 20)), w = 3 + n % 3, h = 2 + n % 2;
		c.fillStyle = 'rgba(40,22,6,0.55)';
		c.fillRect(sx, sy + 1, w + 1, h + 1);
		c.fillStyle = '#6f5c42';
		c.fillRect(sx, sy, w, h);
		c.fillStyle = '#93805f';
		c.fillRect(sx, sy, w - 1, 1);
	}
	return canvas;
}

Soil.prepare = function(images){
	sheets = [spread(images.dirt, 6), spread(images.tunnel, 0)];
	scrap = [canvasOf(TILE, TILE), canvasOf(TILE, TILE)];
	uneven = rough();
};

//Walls that ants dug are not straight. The same again after a sheet
function rough(){
	var k = 2 * Math.PI / (SHEET * TILE), out = new Float32Array(SHEET * TILE * SHEET * TILE), i = 0;
	for(var y = 0; y < SHEET * TILE; y++)
		for(var x = 0; x < SHEET * TILE; x++)
			out[i++] = 0.75 * Math.sin((9 * x + 5 * y) * k) + 0.7 * Math.sin((7 * x - 12 * y) * k + 1) + 0.45 * Math.sin((21 * x + 17 * y) * k + 2) + 0.35 * Math.sin((26 * y - 23 * x) * k + 4);
	return out;
}

//Everything dug on and around a tile, as rectangles and lines between middles:
//[x, y, how far it goes in x, in y, slanted]. dug(dx, dy) tells about the tiles
//around it. The way out goes on to the top.
function shapesOf(dug, top){
	var shapes = [];
	for(var y = -1; y <= 1; y++)
		for(var x = -1; x <= 1; x++){
			if(!dug(x, y)) continue;
			var right = x < 1 && dug(x + 1, y), down = y < 1 && dug(x, y + 1), both = x < 1 && y < 1 && dug(x + 1, y + 1);
			if(!right && !down && !both) shapes.push([x, y, 0, 0]);
			if(right && down && both){
				shapes.push([x, y, 1, 1]);
			} else {
				if(right) shapes.push([x, y, 1, 0]);
				if(down) shapes.push([x, y, 0, 1]);
				if(both) shapes.push([x, y, 1, 1, 1]);
			}
			if(x > -1 && y < 1 && dug(x - 1, y + 1)) shapes.push([x, y, -1, 1, 1]);
			if(y === top) shapes.push([x, y - 1, 0, 1]);
		}
	return shapes.map(function(shape){ return shape.map(function(n, i){ return i < 4 ? n * TILE : n; }); });
}

//from the closest point of a shape to a place
var to = [0, 0];
function reach(s, x, y){
	var dx = x - s[0], dy = y - s[1];
	if(s[4]){
		var part = Math.max(0, Math.min(1, (dx * s[2] + dy * s[3]) / (2 * TILE * TILE)));
		dx -= part * s[2];
		dy -= part * s[3];
	} else {
		dx -= s[2] > 0 ? Math.max(0, Math.min(s[2], dx)) : 0;
		dy -= s[3] > 0 ? Math.max(0, Math.min(s[3], dy)) : 0;
	}
	to[0] = dx;
	to[1] = dy;
	return Math.sqrt(dx * dx + dy * dy);
}

//How far inside of a tunnel a place is, in pixels, on an even wall, and if the
//wall next to it is above (1) or below (-1). Below zero: in the dirt.
var list = [], found = [0, 0];
function depth(shapes, x, y){
	var best = 1e9, bx = 0, by = 0, i, n = shapes.length;
	for(i = 0; i < n; i++){
		var far = reach(shapes[i], x, y);
		list[i * 3] = far;
		list[i * 3 + 1] = to[0];
		list[i * 3 + 2] = to[1];
		if(far < best){
			best = far;
			bx = to[0];
			by = to[1];
		}
	}
	//between two tunnels that part: the more they are on different sides, the rounder
	var more = 0;
	if(n > 1 && best > WIDE - 4 && best < WIDE + 9)
		for(i = 0; i < n; i++){
			var other = list[i * 3], close = 1 - (other - best) / 9;
			if(close > 0 && other > 0) more = Math.max(more, close * (1 - (bx * list[i * 3 + 1] + by * list[i * 3 + 2]) / best / other) / 2);
		}
	found[0] = WIDE + FILLET * Math.min(1, more * 1.6) - best;
	found[1] = best ? -by / best : 0;
}

//The shapes that matter in a square of 8 pixels. None: it is all dirt
function closeTo(shapes, x, y){
	var far = shapes.map(function(shape){ return reach(shape, x, y); }), best = Math.min.apply(null, far);
	return best > WIDE + 16 ? [] : shapes.filter(function(shape, i){ return far[i] < best + 21; });
}

//Paints one tile at tx, ty of the nests. isDug(tx, ty) tells what is dug.
//ground: where to paint it, at gx, gy. mask: where the dug part goes, for the water
Soil.paint = function(isDug, tx, ty, rows, ground, gx, gy, mask){
	function dug(dx, dy){ return ty + dy >= 0 && isDug(tx + dx, ty + dy); }
	var from = [tx % SHEET * TILE, ty % SHEET * TILE], count = 0, x, y;
	for(y = -1; y <= 1; y++)
		for(x = -1; x <= 1; x++) if(dug(x, y)) count++;
	var mx = tx * TILE, my = ty * TILE;
	mask.clearRect(mx, my, TILE, TILE);
	ground.drawImage(sheets[count === 9 ? 1 : 0], from[0], from[1], TILE, TILE, gx, gy, TILE, TILE);
	if(count === 9) mask.fillRect(mx, my, TILE, TILE);
	if(count && count < 9){
		var shapes = shapesOf(dug, -ty), pillar = !dug(0, 0) && dug(1, 0) && dug(-1, 0) && dug(0, 1) && dug(0, -1);
		var hole = scrap[0].getContext('2d'), shade = scrap[1].getContext('2d');
		var holes = hole.createImageData(TILE, TILE), shades = shade.createImageData(TILE, TILE);
		for(var part = 0; part < 16; part++){
			var left = part % 4 * 8, top = (part >> 2) * 8, near = closeTo(shapes, left + 4 - TILE / 2, top + 4 - TILE / 2);
			if(near.length) for(var i = 0; i < 64; i++){
				x = left + i % 8;
				y = top + (i >> 3);
				if(pillar){		//dirt with tunnels on all sides: a round lump
					var px = x + 0.5 - TILE / 2, py = y + 0.5 - TILE / 2, far = Math.sqrt(px * px + py * py);
					found[0] = far - 8.5;
					found[1] = py / far;
				} else {
					depth(near, x + 0.5 - TILE / 2, y + 0.5 - TILE / 2);
					if(ty === 0) found[0] += 6 * Math.exp(-y / 6);		//the way out gets wider at the top
				}
				var k = (y * TILE + x) * 4, deep = found[0] + uneven[(from[1] + y) * SHEET * TILE + from[0] + x], up = found[1], dark = 0;
				if(deep > 0){
					holes.data[k + 3] = 255;
					//under a ceiling the shadow is wider than over a floor
					var wide = 5 + 3 * up;
					if(deep < wide) dark = 0.6 * (1 - deep / wide);
				} else if(deep > -2.2){
					dark = up < -0.35 ? -0.2 : 0.34;		//the edge of the floor catches some light
				}
				if(!dark) continue;
				if(dark < 0){
					shades.data[k] = 255;
					shades.data[k + 1] = 205;
					shades.data[k + 2] = 130;
				}
				shades.data[k + 3] = Math.abs(dark) * 255;
			}
		}
		hole.globalCompositeOperation = 'source-over';
		hole.putImageData(holes, 0, 0);
		mask.drawImage(scrap[0], mx, my);
		hole.globalCompositeOperation = 'source-in';
		hole.drawImage(sheets[1], from[0], from[1], TILE, TILE, 0, 0, TILE, TILE);
		ground.drawImage(scrap[0], gx, gy);
		shade.putImageData(shades, 0, 0);
		ground.drawImage(scrap[1], gx, gy);
	}
	//darker, the deeper
	ground.fillStyle = 'rgba(20,8,0,' + (0.24 * ty / rows).toFixed(3) + ')';
	ground.fillRect(gx, gy, TILE, TILE);
};

root.Soil = Soil;

})(this);
