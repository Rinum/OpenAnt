//Lets two computer colonies play each other and prints how the matches went.
//usage: node test/balance.js [first seed] [matches] [level of red] [minutes]
var Sim = require('../js/Game/Sim.js');
var first = +process.argv[2] || 1, matches = +process.argv[3] || 6, level = +process.argv[4] || 1, minutes = +process.argv[5] || 30;
var wins = [0, 0, 0];
for(var seed = first; seed < first + matches; seed++){
	var sim = new Sim({seed: seed, level: level}), line = '', start = Date.now();
	while(!sim.over && sim.now < minutes * 60 * Sim.TPS){
		sim.tick();
		if(sim.now % (4 * 60 * Sim.TPS) === 0){
			var c = [0, 1];
			line += ' | ' + c.map(function(x){ var y = sim.colonies[x]; return sim.count(x, 0) + "w" + sim.count(x, 1) + "s" + y.stored + "f" + Math.round(y.health) + "h"; }).join(" ");
		}
	}
	wins[sim.over ? sim.winner : 2]++;
	console.log('seed ' + seed + ': ' + (sim.over ? ['black', 'red'][sim.winner] + ' wins' : 'undecided') + ' after ' + (sim.now / 60 / Sim.TPS).toFixed(1) + ' min, ' + ((Date.now() - start) / sim.now).toFixed(3) + ' ms per tick' + line);
}
console.log('black ' + wins[0] + ', red ' + wins[1] + ', undecided ' + wins[2]);
