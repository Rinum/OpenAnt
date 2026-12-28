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
 *	  been there longest goes first, and carries on from the last save;
 *	- who follows a link and finds nobody takes the name too, but is told so,
 *	  and the game only starts when somebody comes, or when they want it to.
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
var VERSION = /(\d+)-$/.exec(PREFIX)[1] * 1;
var PUBLIC_ROOMS = 8;
var MAX_PLAYERS = 8;
var SNAPSHOT_TICKS = 1;			//20 a second
var CROWD_TICKS = 2;			//10 a second, when there are more guests than
var CROWD = 3;
var UNPACKED = 2;				//only half as many for a guest with an older version, who gets them unpacked
var MOST_DELAY = 400;			//milliseconds that a guest may stay behind to keep the ants walking evenly
var SAVE_SECONDS = 5;
var CONNECT_TIMEOUT = 9000;
var SILENCE = 7000;				//a host that says nothing for this long is gone
var NEW_GAME_SECONDS = 30;		//or earlier, when everybody wants to
var HEARTBEAT_SECONDS = 5;
var OTHER_VERSION_SECONDS = 20;

function Net(options){
	this.options = options;
	//status(text), snapshot(snapshot), role(host?), room(name), failed(text),
	//alone(null, 'older' or 'newer'): nobody else is in the room of the link
	this.on = options.on;
	this.invited = !!options.invited;	//we followed a link, so somebody should be there
	this.ping = null;			//milliseconds to the host and back, for a guest
	this.waiting = false;		//we have the room, but wait for somebody before we play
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

var MOST_SAVE = 4e6;	//characters. A real one is much smaller
var NEWS = ['terrain', 'entrances', 'food', 'stats', 'surface_food', 'scent'];	//only in some of the pictures
var MOST_WAITING = 40000;	//bytes. A save and a few pictures of the game
var MOST_PACKED = 12000;	//the same for who gets small pictures, and the save in pieces
var PIECES = 40, PIECE_TICKS = 2, LEAST_PIECE = 1000;	//so a save is there before the next one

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

//Pictures of the game have their own way, where one that is late does not hold up
//all that come after it. Without it they go with the other messages.
function fastWay(connection){
	try {
		return connection.peerConnection.createDataChannel('fast', {negotiated: true, id: 50, ordered: false});
	} catch(e){
		return null;
	}
}
function sendFast(guest, message){
	if(guest.packs) return sendPacked(guest, message.snapshot);
	var text = JSON.stringify(message);
	if(guest.fast && guest.fast.readyState === 'open' && text.length < 2 * PART)
		try { return guest.fast.send(text); } catch(e){}
	send(guest.connection, message);
}

//Small pictures. Of what a guest knows already only the changes go along, and the
//ants are numbers of a few bytes. So most pictures fit in one packet of the
//network, or two, and arrive sooner. Pictures can overtake each other: they have
//numbers, and nothing that is told gets lost.
Net.pack = function(guest, snapshot){
	var told = guest.told, parts = [], key, text;
	var head = {n: guest.pictures = (guest.pictures || 0) + 1, tick: snapshot.tick, game: snapshot.game};
	if(!told){
		told = guest.told = {};
		head.whole = 1;
	}
	for(key in snapshot){
		if(key === 'ants' || key === 'version' || head[key] !== undefined || snapshot[key] === undefined) continue;
		text = JSON.stringify(snapshot[key]);
		if(NEWS.indexOf(key) < 0){
			if(told[key] === text) continue;
			told[key] = text;
		}
		parts.push(JSON.stringify(key) + ':' + text);
	}
	for(key in told)
		if(snapshot[key] === undefined && told[key] !== 'null'){
			told[key] = 'null';
			parts.push(JSON.stringify(key) + ':null');
		}
	return {head: head, news: '{' + parts.join(',') + '}', ants: snapshot.ants};
};

//the length of the text, the text, and for every ant how much its id is more than
//the one before and the rest of it, see Sim.unpack
Net.toBytes = function(picture){
	var text = new TextEncoder().encode(JSON.stringify(picture.head) + '\n' + picture.news), ants = picture.ants;
	var bytes = new Uint8Array(4 + text.length + ants.length / 2 * 9), view = new DataView(bytes.buffer), at = 4 + text.length, last = 0;
	view.setUint32(0, text.length);
	bytes.set(text, 4);
	for(var i = 0; i < ants.length; i += 2){
		var more = ants[i] - last;
		last = ants[i];
		more = more < 0 ? -2 * more - 1 : 2 * more;
		for(; more > 127; more = Math.floor(more / 128)) bytes[at++] = more % 128 + 128;
		bytes[at++] = more;
		view.setUint32(at, ants[i + 1]);
		at += 4;
	}
	return bytes.slice(0, at).buffer;
};

Net.fromBytes = function(buffer){
	var view = new DataView(buffer), length = view.getUint32(0), at = 4 + length, ants = [], last = 0;
	var text = new TextDecoder().decode(new Uint8Array(buffer, 4, length)).split('\n');
	while(at < buffer.byteLength){
		for(var more = 0, size = 1, byte = 128; byte > 127; size *= 128){
			byte = view.getUint8(at++);
			more += byte % 128 * size;
		}
		last += more % 2 ? -(more + 1) / 2 : more / 2;
		ants.push(last, view.getUint32(at));
		at += 4;
	}
	return {head: JSON.parse(text[0]), news: text[1], ants: ants};
};

function sendPacked(guest, snapshot){
	var picture = Net.pack(guest, snapshot);
	if(guest.fast && guest.fast.readyState === 'open' && picture.news.length < 2 * PART - 2000)
		try { return guest.fast.send(Net.toBytes(picture)); } catch(e){}
	send(guest.connection, {type: 'picture', picture: picture});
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
	clearTimeout(this.showing);
	this.queue = [];			//pictures of the game that wait to be shown, for a guest
	this.early = [];
	this.needs = [];
	this.got = {};
	this.extra = {};
	this.known = {};			//what the packed pictures have told: {n, value}
	this.whole = 0;				//the number of the last one that told everything
	this.soon = {};
	this.pieces = '';
	this.ordered = 0;
	this.until = this.behind = 0;
	this.latest = null;
	this.shown = undefined;
	this.ping = null;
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
		if(what === 'silent' && net.silent++ < (net.save ? 10 : net.is_public ? 0 : 6)){
			//Perhaps the host has just left. It takes the matchmaker up to a minute to notice.
			if(!net.is_public) net.on.status('Somebody has this room, but does not answer yet. Trying again...');
			net.enter();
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
			var fast = fastWay(host);
			if(fast){
				fast.binaryType = 'arraybuffer';
				fast.onmessage = function(event){
					if(net.closed || net.attempt !== attempt || net.host !== host) return;
					net.fromHost(typeof event.data === 'string' ? JSON.parse(event.data) : {type: 'picture', picture: Net.fromBytes(event.data)});
				};
			}
			host.send({type: 'hello', id: net.id, name: net.name, side: net.was, has_save: !!net.save, fast: !!fast, packs: true});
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
			} else if(message.type === 'send save' && !settled && net.save){
				send(host, {type: 'save', save: net.save});	//they have only been waiting for us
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
	this.invited = this.waiting = false;
	this.troubles = this.claims = this.silent = 0;
	this.heard = Date.now();
	this.on.room(this.roomName(), this.is_public);
	this.on.role(false);
	clearInterval(this.watch);
	this.watch = setInterval(function(){
		if(Date.now() - net.heard > SILENCE) return net.lostHost(host);
		if(host.open) host.send({type: 'ping', at: Math.round(performance.now())});
	}, 1000);
};

Net.prototype.fromHost = function(message){
	this.heard = Date.now();
	if(message.type === 'snapshot'){
		this.see(message.snapshot);
	} else if(message.type === 'picture'){
		var snapshot = this.unpack(message.picture);
		if(snapshot) this.see(snapshot);
	} else if(message.type === 'piece'){
		this.pieces = (message.first ? '' : this.pieces) + message.text;
		if(message.last) this.save = JSON.parse(this.pieces);
	} else if(message.type === 'pong'){
		var took = performance.now() - message.at;
		this.ping = this.ping === null ? took : this.ping * 0.7 + took * 0.3;
	} else if(message.type === 'save'){
		this.save = message.save;
		this.rank = message.rank;
	} else if(message.type === 'rank'){
		this.rank = message.rank;
	}
};

Net.prototype.see = function(snapshot){
	this.was = snapshot.side;
	if(this.on.heard) this.on.heard(snapshot);
	this.arrange(snapshot);
};

//A packed picture with all that it leaves out, or null when we do not know enough yet
Net.prototype.unpack = function(picture){
	var head = picture.head, news = JSON.parse(picture.news), known = this.known, out = {}, key;
	if(head.whole && head.n > this.whole){
		this.whole = head.n;
		for(key in known) if(known[key].n < head.n) delete known[key];
	}
	for(key in this.soon)		//was faster than the one that told everything
		if(head.n === this.whole && this.soon[key].n > head.n){
			news[key] = this.soon[key].value;
			delete this.soon[key];
		}
	for(key in news)
		if(NEWS.indexOf(key) >= 0){
			out[key] = news[key];
			if(head.n > this.whole && !this.whole) this.soon[key] = {n: head.n, value: news[key]};
		} else if(!known[key] || known[key].n < head.n) known[key] = {n: head.n, value: news[key]};
	if(!this.whole || head.n < this.whole) return null;
	for(key in known) out[key] = known[key].value;
	out.tick = head.tick;
	out.game = head.game;
	out.ants = picture.ants;
	return out;
};

//Pictures of the game do not arrive evenly, and ants would stop and jump. So
//they are shown by the clock of the game, a little behind it: just so much that
//nearly always the next picture is there when the ants have got to the last one.
Net.prototype.arrange = function(snapshot){
	var tick = 1000 / Sim.TPS, now = performance.now(), time = snapshot.tick * tick, net = this;
	var last = this.latest, early = time - now;
	if(last && (snapshot.game || 0) < (last.game || 0))
		return;		//late, from the game before
	if(last && ((snapshot.game || 0) > (last.game || 0) || Math.abs(early - this.early[this.early.length - 1]) > 1500)){
		//a new game, or we have been away
		this.queue.forEach(function(old){ net.present(old, 0); });
		this.queue = [];
		this.early = [];
		this.needs = [];
		this.got = {};
		this.extra = {};
		this.until = this.behind = 0;
		last = this.latest = null;
	}
	if(last && snapshot.tick < last.tick)
		return this.keepNews(snapshot);
	this.early.push(early);
	if(this.early.length > 60) this.early.shift();
	var quickest = Math.max.apply(null, this.early);
	//how long after its time each would have had to be shown, to follow the one before without a stop
	if(last) this.needs.push(quickest - early + time - last.tick * tick);
	if(this.needs.length > 60) this.needs.shift();
	this.latest = snapshot;
	if(this.needs.length){
		//a rare hiccup is not worth being late for all the time
		var wanted = Math.min(MOST_DELAY, this.needs.slice().sort(function(a, b){ return b - a; })[Math.floor(this.needs.length * 0.04)] + 10);
		this.behind = !this.behind ? wanted : wanted > this.behind ? Math.min(wanted, this.behind + 15) : Math.max(wanted, this.behind - 2);
	}
	this.quickest = quickest;
	this.queue.push(snapshot);
	this.showNext();
};

//One that was overtaken. Its picture is old, but what it tells about the ground
//is not told again.
Net.prototype.keepNews = function(snapshot){
	var net = this;
	NEWS.forEach(function(key){
		if(snapshot[key] === undefined || net.got[key] > snapshot.tick) return;
		net.got[key] = snapshot.tick;
		net.extra[key] = snapshot[key];
	});
};

Net.prototype.present = function(snapshot, span){
	for(var i = 0; i < NEWS.length; i++){
		var key = NEWS[i];
		if(snapshot[key] !== undefined) this.got[key] = Math.max(this.got[key] || 0, snapshot.tick);
		else if(this.extra[key] !== undefined) snapshot[key] = this.extra[key];
		delete this.extra[key];
	}
	this.shown = snapshot.tick;
	this.on.snapshot(snapshot, span);
};

//The ants are on their way to the last picture until this.until. Then to the next.
Net.prototype.showNext = function(){
	var net = this, now;
	clearTimeout(this.showing);
	while(this.queue.length){
		now = performance.now();
		if(document.hidden || this.queue.length > 12){
			//slow timers and nobody who looks, or far behind
			this.present(this.queue.shift(), 0);
			this.until = now;
			continue;
		}
		if(this.until > now + 2) break;
		var next = this.queue.shift(), time = next.tick * 1000 / Sim.TPS;
		var length = Math.max(0, time - (this.shown === undefined ? next.tick : this.shown) * 1000 / Sim.TPS);
		//in time for its moment, but never much too fast
		var from = Math.max(this.until, now - 20);
		this.until = Math.max(time - this.quickest + this.behind, from + 0.7 * length);
		this.until = Math.min(this.until, from + 2 * length + 20);
		this.present(next, Math.max(10, this.until - now));
	}
	if(this.queue.length)
		this.showing = setTimeout(function(){ net.showNext(); }, Math.max(0, this.until - performance.now()));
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
	if(this.sim && !this.waiting) this.save = this.sim.save();	//if nobody takes over, we go on from here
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
	this.waiting = false;
	if(!this.goOn(this.save)){
		this.newGame();
		this.waiting = this.invited;
	}
	this.sent = this.beats = 0;
	this.over_since = 0;
	this.on.room(this.roomName(), this.is_public);
	this.on.role(true);
	this.stopClock = Net.clock(1000 / Sim.TPS, function(){ net.tick(); });
	if(this.waiting) this.on.alone(null);
};

//Carry on from a save. Returns whether that worked.
Net.prototype.goOn = function(save){
	if(!save) return false;
	try { this.sim = Sim.load(save); } catch(e){ return false; }	//it came from another browser
	//keep places for those who come back; the last host will not
	this.expected = {};
	for(var id in this.sim.players)
		if(id !== this.id) this.expected[id] = Date.now() + 20000;
	if(!this.sim.players[this.id])
		this.sim.addPlayer(this.id, this.side(), this.name);
	this.seen = null;
	return true;
};

//Somebody came, or we do not want to wait any longer.
Net.prototype.play = function(){
	this.waiting = this.invited = false;
};

//The matchmaker forgets those it does not hear from for a minute, and a browser
//slows the timers of a page in the background down so much that this happens. Our
//clock keeps going there. So a host can look at something else while friends come.
Net.prototype.beat = function(){
	var peer = this.peer;
	if(!peer || peer.destroyed) return;
	if(peer.disconnected && this.beats % 2) peer.reconnect();
	else if(peer.open && peer.socket) peer.socket.send({type: 'HEARTBEAT'});
	this.beats++;
	if(this.waiting && this.beats % (OTHER_VERSION_SECONDS / HEARTBEAT_SECONDS) === 1)
		this.findOtherVersion();
};

//Old and new versions have rooms of their own. A friend whose page was opened
//before an update would never meet us, so look for them there.
Net.prototype.findOtherVersion = function(){
	var net = this, peer = this.peer;
	if(!peer.open) return;
	[VERSION - 1, VERSION + 1].forEach(function(version){
		var other = peer.connect('openant-' + version + '-' + net.roomName(), {reliable: true, serialization: 'json'});
		if(!other) return;
		other.on('open', function(){
			other.close();
			if(!net.closed && net.peer === peer && net.waiting)
				net.on.alone(version < VERSION ? 'older' : 'newer');
		});
		other.on('error', function(){});
		net.later(CONNECT_TIMEOUT, function(){ other.close(); });
	});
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
	this.games = (this.games || 0) + 1;
	this.sim = new Sim({level: this.level});
	if(old){
		//the same people, with the teams shuffled
		Object.keys(old.players).sort(function(){ return Math.random() - 0.5; }).forEach(function(id){
			net.sim.addPlayer(id, net.side(), old.players[id].name);
		});
	} else {
		this.sim.addPlayer(this.id, this.side(), this.name);
	}
	for(var key in this.guests){
		this.guests[key].seen = this.guests[key].told = null;
		this.guests[key].again = false;
	}
	this.again = false;
	this.seen = null;
};

Net.prototype.welcome = function(connection){
	var net = this, guest = {connection: connection, id: null, seen: null, since: Date.now(), budget: 40};
	connection.on('data', function(message){
		if(net.closed || !message || typeof message !== 'object') return;
		if(guest.asked && !guest.id){
			//the save of a friend who comes back to the room where we wait
			if(message.type === 'part' && (connection.gathered || '').length > MOST_SAVE) return connection.close();
			try { message = gather(connection, message); } catch(e){ return connection.close(); }
			if(!message || message.type !== 'save') return;
			if(net.waiting) net.goOn(message.save);
			message = guest.asked;
		}
		if(message.type === 'hello' && !guest.id){
			var id = String(message.id).slice(0, 20);
			if(!/^[a-z0-9]+$/.test(id) || id === net.id || net.guests[id] && net.guests[id].connection.open){
				connection.close();
				return;
			}
			if(net.waiting && message.has_save && !guest.asked){
				//they have played here before, and we have not: go on with their game
				guest.asked = message;
				connection.send({type: 'send save'});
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
			guest.fast = message.fast ? fastWay(connection) : null;
			guest.packs = !!message.packs;
			net.guests[id] = guest;
			if(!known){
				var player = net.sim.addPlayer(id, net.sideFor(message.side), Net.cleanName(message.name));
				net.announce(player.name + ' joined ' + (player.side === Sim.RED ? 'red' : 'black') + '.');
			}
			connection.send({type: 'welcome'});
			net.play();
			net.sendSave();
		} else if(message.type === 'command' && guest.id){
			//ants only move in the next tick, see Ahead.js
			guest.heard = [(guest.heard ? guest.heard[0] : 0) + 1, net.sim.now + 1];
			if(guest.budget <= 0) return;		//nobody can flood the game with orders
			guest.budget--;
			net.sim.command(guest.id, message.command);
			guest.soon = true;	//they want to see what it does
		} else if(message.type === 'ping' && guest.id){
			if(connection.open) connection.send({type: 'pong', at: message.at});
		} else if(message.type === 'again' && guest.id){
			guest.again = true;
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
	this.sent++;
	if(this.sent % (HEARTBEAT_SECONDS * Sim.TPS) === 1) this.beat();
	if(this.waiting) return;
	sim.tick();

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
	var again = null;
	if(sim.over){
		this.over_since = this.over_since || now;
		var ready = this.again ? 1 : 0, people = 1;
		for(id in this.guests){
			people++;
			if(this.guests[id].again) ready++;
		}
		again = {seconds: Math.max(0, Math.ceil(NEW_GAME_SECONDS - (now - this.over_since) / 1000)), ready: ready, of: people};
		if(ready === people || !again.seconds){
			again = null;
			this.over_since = 0;
			this.newGame();
			sim = this.sim;
		}
	}
	//our own picture, every tick
	this.show(sim, again);
	var every = Object.keys(this.guests).length > CROWD ? CROWD_TICKS : SNAPSHOT_TICKS;
	for(id in this.guests){
		guest = this.guests[id];
		if(guest.pieces && guest.pieces.length && this.sent % PIECE_TICKS === 0 && guest.connection.open)
			guest.connection.send(guest.pieces.shift());
		var turn = (sim.over ? this.sent : sim.now) % (guest.packs ? every : every * UNPACKED) === 0;	//scents go along at certain times of the game
		var channel = guest.connection.dataChannel;
		if(!turn && !guest.soon || !guest.connection.open || !sim.players[id] ||
				channel && channel.bufferedAmount + (guest.fast ? guest.fast.bufferedAmount : 0) > (guest.packs ? MOST_PACKED : MOST_WAITING))
			continue;	//a slow connection skips pictures instead of falling behind
		var snapshot = sim.snapshot(id, guest.seen);
		guest.seen = snapshot.version;
		guest.soon = false;
		snapshot.again = again;
		snapshot.game = this.games;
		snapshot.heard = guest.heard || [0, 0];
		sendFast(guest, {type: 'snapshot', snapshot: snapshot});
	}
	if(this.sent % (SAVE_SECONDS * Sim.TPS) === 0)
		this.sendSave();
};

Net.prototype.show = function(sim, again){
	var snapshot = sim.snapshot(this.id, this.seen);
	snapshot.again = again;
	this.seen = snapshot.version;
	this.was = snapshot.side;
	this.on.snapshot(snapshot);
};

//All at once it would keep the pictures of the game waiting. So it goes along with
//them bit by bit, see tick.
function sendPieces(guest, save){
	var text = JSON.stringify(save), size = Math.max(LEAST_PIECE, Math.ceil(text.length / PIECES));
	guest.pieces = [];
	for(var i = 0; i < text.length; i += size)
		guest.pieces.push({type: 'piece', text: text.slice(i, i + size), first: !i, last: i + size >= text.length});
}

//Every guest can carry on. The one who has been here longest is first in line.
Net.prototype.sendSave = function(){
	var net = this, save = this.sim.save(this.id);
	this.saves = (this.saves || 0) + 1;
	Object.keys(this.guests).map(function(id){ return net.guests[id]; }).sort(function(a, b){
		return a.since - b.since;
	}).forEach(function(guest, rank){
		//the first two in line are kept up to date, the others now and then
		if(rank < 2 || !guest.saved || net.saves % 6 === 0){
			if(guest.packs) sendPieces(guest, save);
			if(guest.packs) send(guest.connection, {type: 'rank', rank: rank});
			else send(guest.connection, {type: 'save', save: save, rank: rank});
			guest.saved = true;
		} else {
			send(guest.connection, {type: 'rank', rank: rank});
		}
	});
};

/*
 * For everybody
 */

//Returns, for a guest, how many orders this host has got from us now, or 0.
Net.prototype.command = function(command){
	if(this.sim)
		this.sim.command(this.id, command);
	else if(this.host && this.host.open){
		this.host.send({type: 'command', command: command});
		return ++this.ordered;
	}
	return 0;
};

//The game is over, and we do not want to wait for the next one.
Net.prototype.playAgain = function(){
	if(this.sim)
		this.again = true;
	else if(this.host && this.host.open)
		this.host.send({type: 'again'});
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
	var code = 'setInterval(function(){ postMessage(0); }, ' + Math.max(5, ms / 4) + ');';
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
		timer = setInterval(step, ms / 4);
	}
	return function(){
		if(worker) worker.terminate();
		clearInterval(timer);
	};
};

root.Net = Net;

})(this);
