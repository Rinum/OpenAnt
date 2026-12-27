/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * Paints the food: little green balls, as in SimAnt. They are made pixel by
 * pixel at the size of the other pictures, so that they look like the ants and
 * the ground around them.
 */
(function(root){

var SIZE = 32;

//from the dark side to the light
var GREENS = [[24, 62, 16], [38, 92, 24], [56, 122, 34], [82, 152, 48], [124, 186, 76]];
var OUTLINE = [12, 28, 8], GLINT = [196, 226, 142];

//Where the ball lies on its tile, and its radius. Not always in the middle, or
//a pile would look like a grid.
var PLACES = [[16, 16, 6.5], [14, 17, 6.5], [18, 15, 6.5], [15, 14, 6.5], [17, 18, 6.5]];

function paint(size, ball, shadow){
	var canvas = document.createElement('canvas');
	canvas.width = canvas.height = size;
	var c = canvas.getContext('2d'), pixels = c.createImageData(size, size);
	function set(x, y, color, alpha){
		var k = (y * size + x) * 4;
		for(var i = 0; i < 3; i++) pixels.data[k + i] = color[i];
		pixels.data[k + 3] = alpha;
	}
	function each(dx, dy, work){
		for(var y = 0; y < size; y++)
			for(var x = 0; x < size; x++){
				var nx = (x + 0.5 - ball[0] - dx) / ball[2], ny = (y + 0.5 - ball[1] - dy) / ball[2];
				var far = Math.sqrt(nx * nx + ny * ny);
				if(far <= 1) work(x, y, nx, ny, far);
			}
	}
	//the light comes from the top left, as on the rocks
	if(shadow) each(2, 2, function(x, y){ set(x, y, [0, 0, 0], 95); });
	each(0, 0, function(x, y, nx, ny, far){
		if(far > 1 - 1.05 / ball[2]) return set(x, y, OUTLINE, 255);
		var light = 0.52 * Math.sqrt(Math.max(0, 1 - far * far)) - 0.55 * nx - 0.65 * ny;
		set(x, y, GREENS[Math.max(0, Math.min(4, Math.floor((light + 0.45) * 3.6)))], 255);
	});
	//a bright pixel or two
	var gx = Math.round(ball[0] - ball[2] * 0.4 - 0.5), gy = Math.round(ball[1] - ball[2] * 0.4 - 0.5);
	set(gx, gy, GLINT, 255);
	if(ball[2] > 5) set(gx + 1, gy, GLINT, 255);
	c.putImageData(pixels, 0, 0);
	return canvas;
}

//any number to an unpredictable one
function mix(n){
	n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
	n = Math.imul(n ^ (n >>> 12), 0x297a2d39);
	return (n ^ (n >>> 15)) >>> 0;
}

var Food = {}, sprites = [], bite = null;

Food.prepare = function(){
	sprites = PLACES.map(function(ball){ return paint(SIZE, ball, true); });
	bite = paint(10, [5, 5, 4.5], false);
};

//Draws the ball on a tile. How it lies depends on the tile alone.
Food.draw = function(c, tile, x, y){
	c.drawImage(sprites[mix(tile + 977) % sprites.length], x, y);
};

//the one ball an ant carries, around x, y
Food.drawBite = function(c, x, y){
	c.drawImage(bite, x - 5, y - 5);
};

root.Food = Food;

})(this);
