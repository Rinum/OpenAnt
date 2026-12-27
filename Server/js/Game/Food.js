/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * Paints the food: bright green balls that glow in the middle and get dark
 * towards the edge, the way everybody remembers them from SimAnt. They are made
 * dot by dot at the size of the other pictures.
 */
(function(root){

var SIZE = 32;

//from the edge to the middle, and how far from the middle each one starts
var GREENS = [[0, 66, 0], [0, 104, 0], [0, 146, 0], [0, 190, 0], [16, 226, 10], [40, 255, 24]], RINGS = [0.92, 0.76, 0.6, 0.44, 0.27];

//Where the ball lies on its tile, and its radius. Not always in the middle, or
//a pile would look like a grid.
var PLACES = [[16, 16, 7.5], [15, 17, 7.5], [17, 15, 7.5], [15, 15, 7.5], [17, 17, 7.5]];

function paint(size, ball){
	var canvas = document.createElement('canvas');
	canvas.width = canvas.height = size;
	var c = canvas.getContext('2d'), pixels = c.createImageData(size, size);
	for(var y = 0; y < size; y++)
		for(var x = 0; x < size; x++){
			var nx = (x + 0.5 - ball[0]) / ball[2], ny = (y + 0.5 - ball[1]) / ball[2];
			if(nx * nx + ny * ny > 1) continue;
			//the light is a little above the middle, and to the left as on the rocks
			var far = Math.max(Math.hypot(nx + 0.12, ny + 0.17), Math.hypot(nx, ny) * 0.97), ring = 0;
			while(ring < RINGS.length && far < RINGS[ring]) ring++;
			for(var i = 0; i < 3; i++) pixels.data[(y * size + x) * 4 + i] = GREENS[ring][i];
			pixels.data[(y * size + x) * 4 + 3] = 255;
		}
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
	sprites = PLACES.map(function(ball){ return paint(SIZE, ball); });
	bite = paint(10, [5, 5, 4.6]);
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
