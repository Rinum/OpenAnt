/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * Playing with others, without a game server. The browser of one player, the
 * host, runs the game. The others connect straight to it (WebRTC). A public
 * matchmaking service, the PeerJS cloud, only introduces the browsers.
 *
 * A room is a name. The host is whoever holds that name at the matchmaker:
 *	- to enter a room, try to connect to its name;
 *	- if nobody has the name, take it and become the host;
 *	- if the host leaves, everybody enters the room again. The guest who has
 *	  been there longest goes first, and carries on from the last save.
 * Public rooms have fixed names, which makes "quick match" possible: try them
 * one after another until one has a free place.
 *
 * The first part of a name says what is played there: r-... is black against
 * red, c1-, c2- and c3-... is everybody against an easy, normal or hard computer.
 * So whoever hosts, now or later, knows the rules.
 *
 *	var net = new Net({room: 'r-ab12c', name: 'Ann', on: {...}});
 */
(function(root){

var PREFIX = 'openant-3-';		//change the number when old and new versions can not play together
var PUBLIC_ROOMS = 8;
var MAX_PLAYERS = 8;
var SNAPSHOT_TICKS = 4;			//5 a second
var SAVE_SECONDS = 5;
var CONNECT_TIMEOUT = 9000;
var SILENCE = 7000;				//a host that says nothing for this long is gone
var NEW_GAME_SECONDS = 15;

function Net(options){
	this.options = options;
	this.on = options.on;		//status(text), snapshot(snapshot), role(host?), room(name), failed(text)
	this.room = options.room;	//null for a quick match
	this.is_public = !options.room;
	var together = /^c([123])-/.exec(options.room || '');
	this.coop = !!together;
	this.level = together ? [0.6, 1, 1.35][together[1] - 1] : 1;
	this.name = options.name;
	this.config = options.peer || {};
	this.slot = 0;
	this.id = Math.random().toString(36).slice(2, 12);	//who we are in the game
	this.peer = null;
	this.host = null;			//connection to the host, for a guest
	this.guests = {};			//connections, for the host
	this.sim = null;
	this.save = null;			//the last save of the host
	this.rank = 0;				//our place in line to become the host
	this.closed = false;
	this.attempt = 0;
	this.enter();
}

Net.PUBLIC = 'public-';

//A connection does not take messages over 16 KB. Bigger ones go in parts.
var PART = 7000;
function send(connection, message){
	if(!connection.open) return;
	var text = JSON.stringify(message);
	if(text.length < PART)
		return connection.send(message);
	for(var i = 0; i < text.length; i += PART)
		connection.send({type: 'part', text: text.slice(i, i + PART), last: i + PART >= text.length});
}

//Returns the whole message, or null while parts are missing. They come in order.
function gather(connection, message){
	if(message.type !== 'part')
		return message;
	connection.gathered = (connection.gathered || '') + message.text;
	if(!message.last)
		return null;
	var text = connection.gathered;
	connection.gathered = '';
	return JSON.parse(text);
}

Net.prototype.roomName = function(){
	return this.is_public ? Net.PUBLIC + (this.slot + 1) : this.room;
};

//Later work is dropped when the attempt it belongs to is over.
Net.prototype.later = function(ms, work){
	var net = this, attempt = this.attempt;
	return setTimeout(function(){
		if(!net.closed && net.attempt === attempt) work();
	}, ms);
};

Net.prototype.reset = function(){
	this.attempt++;
	if(this.stopClock) this.stopClock();
	this.stopClock = null;
	clearInterval(this.watch);
	if(this.peer) this.peer.destroy();
	this.peer = this.host = null;
	this.guests = {};
};

/*
 * Entering a room
 */

Net.prototype.enter = function(){
	var net = this;
	this.reset();
	var attempt = this.attempt, settled = false;
	var peer = this.peer = new Peer(this.config);

	//what: 'free' when nobody has the name, 'full', or 'silent'
	function next(what){
		if(settled || net.closed || net.attempt !== attempt)
			return;
		settled = true;
		if(what === 'silent' && net.silent++ < (net.save ? 10 : net.is_public ? 0 : 2)){
			net.enter();	//perhaps the host is just leaving
		} else if(what === 'silent' && !net.is_public){
			net.fail('Could not connect to the host. Some networks do not allow direct connections. Try another network.');
		} else if(what !== 'free' && net.is_public && net.slot < PUBLIC_ROOMS - 1){
			net.slot++;
			net.save = null;	//that was another game
			net.silent = 0;
			net.enter();
		} else if(what !== 'free'){
			net.fail(net.is_public ? 'All public rooms are full. Try again later, or start your own.' : 'This room is full.');
		} else {
			net.claim();
		}
	}

	peer.on('open', function(){
		if(net.attempt !== attempt) return;
		var host = peer.connect(PREFIX + net.roomName(), {reliable: true, serialization: 'json'});
		host.on('open', function(){
			host.send({type: 'hello', id: net.id, name: net.name, side: net.was});
		});
		host.on('data', function(message){
			if(net.closed || net.attempt !== attempt || !message) return;
			message = gather(host, message);
			if(!message) return;
			if(message.type === 'full'){
				next('full');
			} else if(message.type === 'welcome' && !settled){
				settled = true;
				net.join(host);
			} else if(settled){
				net.fromHost(message);
			}
		});
		host.on('close', function(){
			if(settled) net.lostHost(host); else next('silent');
		});
	});
	peer.on('error', function(error){
		if(net.attempt !== attempt) return;
		if(error.type === 'peer-unavailable')
			next('free');
		else if(!settled || !net.host)
			net.trouble(error);
	});
	//somebody has the name, but can not be reached
	this.later(CONNECT_TIMEOUT, function(){ next('silent'); });
};

Net.prototype.trouble = function(error){
	if(error && error.type === 'browser-incompatible')
		return this.fail('This browser can not play online.');
	if(++this.troubles > 4)
		return this.fail('Could not reach the matchmaker. You can still play against the computer.');
	var net = this;
	this.on.status('Trying again...');
	this.attempt++;
	this.later(2000, function(){ net.enter(); });
};
Net.prototype.troubles = 0;
Net.prototype.silent = 0;

Net.prototype.fail = function(text){
	this.close();
	this.on.failed(text);
};

/*
 * As a guest
 */

Net.prototype.join = function(host){
	var net = this;
	this.host = host;
	this.sim = null;
	this.troubles = this.claims = this.silent = 0;
	this.heard = Date.now();
	this.on.room(this.roomName(), this.is_public);
	this.on.role(false);
	clearInterval(this.watch);
	this.watch = setInterval(function(){
		if(Date.now() - net.heard > SILENCE) net.lostHost(host);
	}, 1000);
};

Net.prototype.fromHost = function(message){
	this.heard = Date.now();
	if(message.type === 'snapshot'){
		this.was = message.snapshot.side;
		this.on.snapshot(message.snapshot);
	} else if(message.type === 'save'){
		this.save = message.save;
		this.rank = message.rank;
	} else if(message.type === 'rank'){
		this.rank = message.rank;
	}
};

Net.prototype.lostHost = function(host){
	if(this.closed || this.host !== host)
		return;
	var net = this;
	this.host = null;
	this.reset();
	this.on.status('The host left. Moving the game...');
	//the first in line takes over at once, the others give it time to
	this.later(this.rank === 0 ? 300 : 2500 + 3000 * this.rank, function(){
		if(net.rank === 0) net.claim(); else net.enter();
	});
};

/*
 * The page goes to the background on a phone, which will soon stop it
 */

Net.prototype.suspend = function(){
	if(this.closed || this.suspended) return;
	this.suspended = true;
	if(this.sim) this.save = this.sim.save();	//if nobody takes over, we go on from here
	this.sim = null;
	this.reset();
};

Net.prototype.resume = function(){
	if(this.closed || !this.suspended) return;
	this.suspended = false;
	this.silent = this.claims = this.troubles = 0;
	this.on.status('Coming back to the game...');
	this.enter();
};

/*
 * As the host
 */

Net.prototype.claims = 0;

Net.prototype.claim = function(){
	var net = this;
	this.reset();
	var attempt = this.attempt;
	var peer = this.peer = new Peer(PREFIX + this.roomName(), this.config), open = false;
	peer.on('open', function(){
		if(net.attempt !== attempt) return;
		open = true;
		net.startHosting();
	});
	peer.on('connection', function(guest){
		if(net.attempt === attempt) net.welcome(guest);
	});
	peer.on('disconnected', function(){
		//only the matchmaker is gone. The game goes on; try to be found again
		if(net.attempt === attempt && open && !peer.destroyed)
			net.later(3000, function(){ if(!peer.destroyed && peer.disconnected) peer.reconnect(); });
	});
	peer.on('error', function(error){
		if(net.attempt !== attempt) return;
		if(open){
			//we were gone for so long that somebody else has taken over
			if(error.type === 'unavailable-id'){
				net.sim = null;
				net.enter();
			}
			return;
		}
		if(error.type === 'unavailable-id'){
			//Somebody was faster, or the matchmaker has not noticed yet that
			//the last host is gone, which can take a minute.
			if(++net.claims > 25)
				return net.fail('Could not get into the room. Try again in a minute.');
			net.attempt++;
			net.later(1500 + Math.random() * 1500, function(){ net.enter(); });
		} else {
			net.trouble(error);
		}
	});
};

Net.prototype.startHosting = function(){
	var net = this;
	this.troubles = this.claims = this.silent = 0;
	this.sim = null;
	if(this.save){
		try { this.sim = Sim.load(this.save); } catch(e){}	//it came from another browser
	}
	if(this.sim){
		//keep places for those who come back; the last host will not
		this.expected = {};
		for(var id in this.sim.players)
			if(id !== this.id) this.expected[id] = Date.now() + 20000;
		if(!this.sim.players[this.id])
			this.sim.addPlayer(this.id, this.side(), this.name);
	} else {
		this.newGame();
	}
	this.sent = 0;
	this.over_since = 0;
	this.on.room(this.roomName(), this.is_public);
	this.on.role(true);
	this.stopClock = Net.clock(1000 / Sim.TPS, function(){ net.tick(); });
};

//in a co-op room, everybody is on the black side
Net.prototype.side = function(){
	return this.coop ? Sim.BLACK : undefined;
};

//Those who come back get their old side, unless that makes it the bigger team.
Net.prototype.sideFor = function(wish){
	if(!this.coop && (wish === Sim.BLACK || wish === Sim.RED) &&
			this.sim.playersOf(wish).length <= this.sim.playersOf(1 - wish).length)
		return wish;
	return this.side();
};

Net.prototype.newGame = function(){
	var old = this.sim, net = this;
	this.expected = {};
	this.sim = new Sim({level: this.level});
	if(old){
		//the same people, with the teams shuffled
		Object.keys(old.players).sort(function(){ return Math.random() - 0.5; }).forEach(function(id){
			net.sim.addPlayer(id, net.side(), old.players[id].name);
		});
	} else {
		this.sim.addPlayer(this.id, this.side(), this.name);
	}
	for(var key in this.guests)
		this.guests[key].seen = null;
	this.seen = null;
};

Net.prototype.welcome = function(connection){
	var net = this, guest = {connection: connection, id: null, seen: null, since: Date.now(), budget: 40};
	connection.on('data', function(message){
		if(net.closed || !message || typeof message !== 'object') return;
		if(message.type === 'hello' && !guest.id){
			var id = String(message.id).slice(0, 20);
			if(!/^[a-z0-9]+$/.test(id) || id === net.id || net.guests[id] && net.guests[id].connection.open){
				connection.close();
				return;
			}
			delete net.expected[id];
			var known = Object.prototype.hasOwnProperty.call(net.sim.players, id);
			if(!known && Object.keys(net.sim.players).length >= MAX_PLAYERS){
				connection.send({type: 'full'});
				setTimeout(function(){ connection.close(); }, 1000);
				return;
			}
			guest.id = id;
			net.guests[id] = guest;
			if(!known){
				var player = net.sim.addPlayer(id, net.sideFor(message.side), Net.cleanName(message.name));
				net.announce(player.name + ' joined ' + (player.side === Sim.RED ? 'red' : 'black') + '.');
			}
			connection.send({type: 'welcome'});
			net.sendSave();
		} else if(message.type === 'command' && guest.id && guest.budget > 0){
			guest.budget--;		//nobody can flood the game with orders
			net.sim.command(guest.id, message.command);
		}
	});
	connection.on('close', function(){ net.drop(guest); });
	connection.on('error', function(){ net.drop(guest); });
};

Net.prototype.drop = function(guest){
	if(this.closed || !guest.id || this.guests[guest.id] !== guest || !this.sim)
		return;
	var player = this.sim.players[guest.id];
	delete this.guests[guest.id];
	this.sim.removePlayer(guest.id);
	if(player) this.announce(player.name + ' left.');
	this.sendSave();	//without the one who left
};

Net.prototype.announce = function(text){
	this.sim.say(Sim.BLACK, text);
	this.sim.say(Sim.RED, text);
};

Net.prototype.tick = function(){
	var sim = this.sim, now = Date.now(), id, guest;
	sim.tick();
	this.sent++;

	if(this.sent % Sim.TPS === 0){
		for(id in this.guests){
			guest = this.guests[id];
			guest.budget = 40;
			var state = guest.connection.peerConnection && guest.connection.peerConnection.iceConnectionState;
			if(state === 'failed' || state === 'closed') this.drop(guest);
		}
		for(id in this.expected)
			if(this.expected[id] < now){
				delete this.expected[id];
				sim.removePlayer(id);
			}
	}
	if(sim.over){
		this.over_since = this.over_since || now;
		if(now - this.over_since > NEW_GAME_SECONDS * 1000){
			this.over_since = 0;
			this.newGame();
			sim = this.sim;
		}
	}
	//our own picture, every tick
	this.show(sim);
	if(this.sent % SNAPSHOT_TICKS === 0)
		for(id in this.guests){
			guest = this.guests[id];
			var channel = guest.connection.dataChannel;
			if(!guest.connection.open || !sim.players[id] || channel && channel.bufferedAmount > 200000)
				continue;	//a slow connection skips pictures instead of falling behind
			var snapshot = sim.snapshot(id, guest.seen);
			guest.seen = snapshot.version;
			send(guest.connection, {type: 'snapshot', snapshot: snapshot});
		}
	if(this.sent % (SAVE_SECONDS * Sim.TPS) === 0)
		this.sendSave();
};

Net.prototype.show = function(sim){
	var snapshot = sim.snapshot(this.id, this.seen);
	this.seen = snapshot.version;
	this.was = snapshot.side;
	this.on.snapshot(snapshot);
};

//Every guest can carry on. The one who has been here longest is first in line.
Net.prototype.sendSave = function(){
	var net = this, save = this.sim.save(this.id);
	this.saves = (this.saves || 0) + 1;
	Object.keys(this.guests).map(function(id){ return net.guests[id]; }).sort(function(a, b){
		return a.since - b.since;
	}).forEach(function(guest, rank){
		//the first two in line are kept up to date, the others now and then
		if(rank < 2 || !guest.saved || net.saves % 6 === 0){
			send(guest.connection, {type: 'save', save: save, rank: rank});
			guest.saved = true;
		} else {
			send(guest.connection, {type: 'rank', rank: rank});
		}
	});
};

/*
 * For everybody
 */

Net.prototype.command = function(command){
	if(this.sim)
		this.sim.command(this.id, command);
	else if(this.host && this.host.open)
		this.host.send({type: 'command', command: command});
};

Net.prototype.close = function(){
	if(this.closed) return;
	this.closed = true;
	this.reset();
	this.sim = null;
};

Net.cleanName = function(name){
	return String(name || '').replace(/[^\w \-.']/g, '').trim().slice(0, 16) || 'Ant';
};

//Calls work at a steady rate, also when the page is in the background, where
//browsers slow down normal timers. Returns a function that stops it.
Net.clock = function(ms, work){
	var code = 'setInterval(function(){ postMessage(0); }, ' + Math.max(5, ms / 2) + ');';
	var next = performance.now() + ms, worker = null, timer = null;
	function step(){
		var now = performance.now();
		if(now - next > 1000) next = now;		//the computer slept: do not catch up
		for(; next <= now; next += ms) work();
	}
	try {
		var url = URL.createObjectURL(new Blob([code], {type: 'text/javascript'}));
		worker = new Worker(url);
		worker.onmessage = step;
	} catch(e){
		timer = setInterval(step, ms / 2);
	}
	return function(){
		if(worker) worker.terminate();
		clearInterval(timer);
	};
};

root.Net = Net;

})(this);
