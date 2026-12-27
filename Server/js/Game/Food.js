/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * Paints the food: bright green balls that glow in the middle and get dark
 * towards the edge, the way everybody remembers them from SimAnt. Up to four of
 * them lie on a tile, so close that a pile looks like one. They are made dot by
 * dot at the size of the other pictures.
 */
(function(root){

//from the edge to the middle, and how far from the middle each one starts
var GREENS = [[0, 66, 0], [0, 104, 0], [0, 146, 0], [0, 190, 0], [16, 226, 10], [40, 255, 24]], RINGS = [0.92, 0.76, 0.6, 0.44, 0.27];

var RADIUS = 8;
//Where the four balls of a tile lie: rows a little out of line, or a pile would
//look like a grid. One row of numbers for every way they can lie.
var PLACES = [
	[[9, 8], [25, 8], [7, 24], [23, 24]],
	[[7, 8], [23, 9], [9, 24], [25, 25]],
	[[8, 7], [24, 8], [8, 23], [24, 24]],
	[[8, 9], [24, 7], [7, 25], [23, 23]]
];
//which of them is there first. It is the last one to go
var ORDER = [[0, 1, 2, 3], [3, 2, 1, 0], [1, 0, 3, 2], [2, 3, 0, 1], [1, 3, 0, 2], [2, 0, 3, 1]];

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

var Food = {}, ball = null, bite = null;

Food.prepare = function(){
	ball = paint(2 * RADIUS, [RADIUS, RADIUS, RADIUS]);
	bite = paint(10, [5, 5, 4.6]);
};

//Draws the balls on a tile. How they lie depends on the tile alone, so those
//that are left stay where they are.
Food.draw = function(c, tile, pieces, x, y){
	var luck = mix(tile + 977), places = PLACES[luck % PLACES.length], order = ORDER[(luck >>> 8) % ORDER.length];
	//from the top down, whichever they are
	for(var i = 0; i < 4; i++)
		if(order.indexOf(i) < pieces) c.drawImage(ball, x + places[i][0] - RADIUS, y + places[i][1] - RADIUS);
};

//the one ball an ant carries, around x, y
Food.drawBite = function(c, x, y){
	c.drawImage(bite, x - 5, y - 5);
};

root.Food = Food;

})(this);
