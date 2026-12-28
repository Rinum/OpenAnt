/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * Puts the game together on top of Prime: a controller that runs the game, an
 * object that draws it, and the panel around it.
 */

Prime.prototype.load = function(){
	this.game = new GameController(this);
	this.add_controller(this.game);
};

function $(id){ return document.getElementById(id); }

function remember(key, value){
	try {
		if(value === undefined) return window.localStorage.getItem('openant.' + key);
		window.localStorage.setItem('openant.' + key, value);
	} catch(e){}	//private windows may not allow it
	return null;
}

//a phone or tablet
var TOUCH = !!window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches;

//Slow, normal, fast and ultra, as in SimAnt
var SPEEDS = [['\u00bd', 0.5], ['1', 1], ['2', 2], ['5', 5]];

//nobody clicks with a finger
function words(text){
	return !TOUCH ? text : text.replace(/ouble-click/g, 'ouble-tap').replace(/\bClick/g, 'Tap').replace(/\bclick/g, 'tap');
}

/*
 * GameController
 */

GameController = function(parent){
	this.parent = parent;
	this.viewport = parent.viewport;
	this.view = null;
	this.sim = null;		//a game on this computer
	this.net = null;		//or one with others
	this.yard = null;		//the full game that sim is one patch of
	this.sound = new Sound();
	this.history = [];		//for the graphs
	this.paused = false;
	//the lines on the bars: for the yellow ant, and for the colony
	this.marks = [Sim.MARK, Sim.MARK].map(function(most, i){ return remember('mark' + i) === null ? most : Number(remember('mark' + i)) || 0; });
	this.marked = 0;
	this.notices = remember('notices') !== 'off';
	this.speed = SPEEDS[remember('speed')] ? Number(remember('speed')) : 1;
	this.tool = null;
	this.exchange = false;
	this.said = 0;
	this.keys = {};
	this.init();
};

GameController.prototype.init = function(){
	var game = this;
	if(TOUCH){
		document.body.classList.add('touch');
		Array.prototype.forEach.call(document.querySelectorAll('#help li, #help p'), function change(part){
			if(part.nodeType === 3) part.nodeValue = words(part.nodeValue);
			else Array.prototype.forEach.call(part.childNodes, change);
		});
	}
	Loading.pictures(function(images){
		Loading.steps(View.prepare(images).concat(function(){
			game.view = new View(game.viewport, images);
			game.parent.add_object(game.view);
			game.bindMouse();
			game.bindPanel();
			drawLogo($('logo'), images);
			game.demo();
		}, function(){
			game.run();		//paints the ground
			game.view.render();
		}), function(){
			game.openMenu();
			Loading.hide();
			game.bindApp();
		});
	}, function(file){
		Loading.fail('Could not load ' + file + '. Please reload the page.');
	});
};

//What connects players. It tries out what the browser can do, which takes longer
//than all the rest, so it only comes when somebody wants to play online.
GameController.prototype.needPeer = function(done){
	if(typeof Peer !== 'undefined'){
		if(done) done(true);
		return;
	}
	var game = this, script;
	if(done) (this.peer_waits = this.peer_waits || []).push(done);
	if(this.peer_comes) return;
	this.peer_comes = true;
	function end(){
		var waits = game.peer_waits || [];
		game.peer_comes = false;
		game.peer_waits = [];
		waits.forEach(function(wait){ wait(typeof Peer !== 'undefined'); });
	}
	script = document.createElement('script');
	script.src = 'js/Prime/Modules/peerjs.min.js';
	script.onload = script.onerror = end;
	document.head.appendChild(script);
};

/*
 * Starting and stopping
 */

GameController.prototype.stop = function(){
	if(this.net){
		this.net.close();
		//the address was that of the room
		if(this.room && this.room === this.roomInLink()) this.clearLink();
	}
	this.keep();
	this.net = this.sim = this.yard = null;
	this.history = [];
	this.hideInfo();
	this.paused = false;
	this.said = 0;
	this.setTool(null);
	this.setExchange(false);
	this.view.reset();
	$('over').hidden = $('graphs').hidden = $('yard').hidden = $('yard_button').hidden = true;
	$('messages').textContent = '';
	$('tools').hidden = true;
	$('room').hidden = $('invite').hidden = true;
	this.room = null;
	this.company = 1;		//players the last time we looked
	$('waiting').hidden = true;
	document.body.classList.remove('online');
	this.refreshToggles();
};

//two computer colonies behind the menu
GameController.prototype.demo = function(){
	this.stop();
	this.sim = new Sim();
	this.sim.addPlayer('me', Sim.BLACK);
	this.is_demo = true;
	this.startClock();
	this.view.follow = false;
	this.view.look('surface', 16 * Sim.W + 16);
};

//saved: a game to go on with
GameController.prototype.startLocal = function(options, saved){
	this.stop();
	this.is_demo = false;
	this.options = options;
	this.sim = saved ? Sim.load(saved) : new Sim(options);
	if(!saved) this.sim.addPlayer('me', Sim.BLACK, 'You');
	this.begin();
	$('tools').hidden = !options.experiment;
	if(options.experiment){
		//most tools work on the surface
		this.view.follow = false;
		this.view.look('surface', 16 * Sim.W + 16);
		this.notice('Pick a tool, then click on the map.');
	} else {
		this.notice(saved ? 'Welcome back.' : 'Click to walk. Double-click to pick up food, dig, or go through an entrance.');
	}
};

GameController.prototype.startFull = function(options, saved){
	this.stop();
	this.is_demo = false;
	this.options = {full: true, level: options.level};
	this.yard = saved ? Yard.load(saved) : new Yard(options);
	this.sim = this.yard.sim;
	if(!saved) this.sim.addPlayer('me', Sim.BLACK, 'You');
	this.begin();
	$('yard_button').hidden = false;
	if(this.yard.lost) this.openYard('This colony is lost. Choose another one of yours.');
	else if(saved) this.notice('Welcome back.');
};

GameController.prototype.begin = function(){
	this.startClock();
	$('menu').hidden = true;
	if(remember('sound') !== 'off') this.sound.setOn(true);
	this.refreshToggles();
};

//Games on this computer are kept in the browser, one quick and one full game.
var SAVE_VERSION = 2;

GameController.prototype.keep = function(){
	if(!this.sim || this.is_demo || this.net || this.options.experiment) return;
	var name = this.yard ? 'full' : 'quick', over = this.yard ? this.yard.over : this.sim.over;
	remember('game.' + name, over ? '' : JSON.stringify({version: SAVE_VERSION, level: this.options.level, about: this.progress(this.yard || this.sim), data: (this.yard || this.sim).save()}));
};

//how far a game on this computer is, in a few words
GameController.prototype.progress = function(game){
	function percent(part, all){ return Math.round(100 * part / all) + '%'; }
	if(game.patches){
		var land = game.count();
		return 'Yard ' + percent(land.black, game.patches.length) + ' yours, house ' + percent(land.house, land.house_size);
	}
	var minutes = Math.floor(game.now / Sim.TPS / 60);
	return (minutes ? minutes + ' min played, ' : 'Just begun, ') + game.count(Sim.BLACK) + ' ants against ' + game.count(Sim.RED);
};

//The button to go on with a game says which one it is
GameController.prototype.showKept = function(name){
	var saved = this.is_demo ? this.kept(name) : null, button = $('continue_' + name), about = saved && saved.about;
	button.hidden = !saved;
	if(!saved) return;
	if(!about)		//from before this was kept along
		try { about = this.progress((name === 'full' ? Yard : Sim).load(saved.data)); } catch(e){ about = ''; }
	button.lastElementChild.textContent = {0.6: 'Easy. ', 1: 'Normal. ', 1.35: 'Hard. '}[saved.level] + about;
};

GameController.prototype.kept = function(name){
	try {
		var saved = JSON.parse(remember('game.' + name) || 'null');
		return saved && saved.version === SAVE_VERSION ? saved : null;
	} catch(e){
		return null;
	}
};

GameController.prototype.goOn = function(name){
	var saved = this.kept(name);
	try {
		if(name === 'full') this.startFull({level: saved.level}, saved.data);
		else this.startLocal({level: saved.level}, saved.data);
	} catch(e){
		remember('game.' + name, '');
		this.sim = this.yard = null;
		this.demo();
		this.openMenu();
		$('menu_error').textContent = 'That game can not be opened any more.';
	}
};

GameController.prototype.startClock = function(){
	this.next = performance.now();
	this.seen = null;
};

//invited: by the link of a friend, who should be there already
GameController.prototype.startOnline = function(room, invited){
	var game = this, menu = !$('menu').hidden;
	if(typeof Peer === 'undefined')
		return this.needPeer(function(came){
			if(menu && $('menu').hidden) return;		//started something else meanwhile
			if(came) game.startOnline(room, invited);
			else $('menu_error').textContent = 'Playing online does not work right now. Are you online?';
		});
	this.stop();
	this.is_demo = false;
	var name = Net.cleanName($('name').value);
	remember('name', name);
	$('menu').hidden = true;
	this.showWaiting(room ? 'Entering the room...' : 'Looking for a game...');
	if(remember('sound') !== 'off') this.sound.setOn(true);
	this.refreshToggles();
	document.body.classList.add('online');
	this.net = new Net({
		room: room,
		invited: invited,
		name: name,
		peer: window.OPENANT_PEER,
		on: {
			status: function(text){ game.showWaiting(text); },
			alone: function(version){ game.showAlone(version); },
			snapshot: function(snapshot, span){
				$('waiting').hidden = true;
				game.take(snapshot, span);
			},
			role: function(host){
				game.is_host = host;
				game.view.ahead = host ? null : new Ahead();
			},
			heard: function(snapshot){ if(game.view.ahead) game.view.ahead.hear(snapshot, performance.now()); },
			room: function(name, is_public){ game.showRoom(name, is_public); },
			failed: function(text){
				game.net = null;		//it has closed itself. The link stays, to try again
				game.demo();
				game.openMenu();
				$('menu_error').textContent = text;
			}
		}
	});
};

GameController.prototype.showWaiting = function(text){
	$('waiting').hidden = false;
	$('waiting_text').textContent = text;
	$('waiting_help').hidden = $('waiting_play').hidden = $('waiting_reload').hidden = true;
};

//We followed a link and nobody is there. Never start a game as if they were.
//version: when a friend was found with an 'older' or 'newer' version of the game
GameController.prototype.showAlone = function(version){
	this.showWaiting(version ? 'Your friend has ' + (version === 'older' ? 'an older' : 'a newer') + ' version of the game.' : 'Nobody else is in this room right now.');
	$('waiting_help').textContent = version === 'older' ? 'Ask them to reload their page and to join again. The game starts by itself when they are here.' :
		version ? 'Reload this page to get it, then join again.' :
		'Ask your friend to open the same link, or to go back to the page of the game if they left it. Keep this page open: the game starts by itself when they are here.';
	$('waiting_help').hidden = false;
	$('waiting_reload').hidden = version !== 'newer';
	$('waiting_play').hidden = version === 'newer';
};

//Also called when the game moves to another host. The box only opens by itself
//the first time, and not in a quick match where others are already; the Invite
//button brings it back whenever it is wanted.
GameController.prototype.showRoom = function(name, is_public){
	$('invite').hidden = false;
	if(this.room !== name) this.showInvite(!is_public || !!this.net.sim);
	this.room = name;
	$('room_link').value = this.address() + '#' + name;
	$('room_code').textContent = name;
	window.history.replaceState(null, '', '#' + name);
	remember('room', name);
};

GameController.prototype.showInvite = function(on){
	$('room').hidden = !on;
	$('invite').classList.toggle('on', on);
};

//Who is here, in the box with the link and on its button.
GameController.prototype.showPeople = function(snapshot){
	var ping = this.net.ping, delay = ping === null ? '' : 'Your connection to the host: ' + Math.round(ping / 10) * 10 + ' ms' + (ping > 250 ? ', slow' : '');
	if($('delay').textContent !== delay) $('delay').textContent = delay;
	var people = snapshot.players.map(function(player){
		return player.name + ' (' + (player.side === Sim.RED ? 'red' : 'black') + ')';
	}).join(', ');
	if(people === this.people) return;
	this.people = people;
	$('people').textContent = snapshot.players.length > 1 ? 'Playing now: ' + people : 'Nobody else is here yet. ' + (TOUCH ?
		'They can only join while this page is on your screen, so come back to it after you send the link.' :
		'Keep this page open. It may be in the background.');
	$('invite').textContent = snapshot.players.length > 1 ? 'Players:\u00a0' + snapshot.players.length : 'Invite';
};

GameController.prototype.clearLink = function(){
	window.history.replaceState(null, '', window.location.href.split('#')[0]);
};

GameController.prototype.leave = function(){
	this.clearLink();
	this.demo();
	this.openMenu();
};

GameController.prototype.command = function(command){
	if(this.is_demo) return;
	var view = this.view, time = performance.now(), me = view.now && view.now.you;
	if(this.net && (command.type === 'move' || command.type === 'act'))
		view.aim = {tile: command.y * Sim.W + command.x, until: time + 700};
	if(this.net){
		var n = this.net.command(command);
		if(n && view.ahead) view.ahead.order(command, n, time, view, me && view.positions(time)[me.id], this.net.ping);
	} else if(this.sim){
		this.sim.command('me', command);
	}
};

//Prime calls this before every frame.
GameController.prototype.run = function(){
	if(!this.view)
		return;
	var now = performance.now();
	if(this.sim){
		//constant game speed, whatever the speed of the graphics
		var step = 1000 / Sim.TPS / (this.is_demo ? 1 : SPEEDS[this.speed][1]), ticks = 0;
		if(this.paused || !$('help').hidden || !this.is_demo && !($('menu').hidden && $('yard').hidden && $('graphs').hidden)) this.next = now + step;
		while(this.next <= now && ticks < 10){
			(this.yard || this.sim).tick();
			this.next += step;
			ticks++;
		}
		if(this.next <= now) this.next = now;	//too slow, or back from another tab
		if(ticks || !this.seen){
			var snapshot = this.sim.snapshot('me', this.seen);
			this.seen = snapshot.version;
			this.take(snapshot);
		}
		if(this.sim.over && this.is_demo) this.demo();
		if(this.yard) this.followYard();
		if(!this.kept_at || now - this.kept_at > 10000){
			this.kept_at = now;
			if(ticks) this.keep();
		}
	}
	this.scrollCamera(now);
};

GameController.prototype.take = function(snapshot, span){
	var restarted = this.view.now && snapshot.tick < this.view.now.tick;
	if(!this.net) this.view.ahead = null;
	if(restarted){
		this.said = 0;
		this.history = [];
		$('over').hidden = true;
		this.view.follow = true;
	}
	//somebody came in: the link has done its work
	if(this.net && snapshot.players.length > this.company) this.showInvite(false);
	if(this.net) this.showPeople(snapshot);
	this.company = snapshot.players.length;
	this.view.take(snapshot, performance.now(), span);
	if(snapshot.stats) this.record(snapshot);
	if(this.is_demo)
		return this.drawPanel(snapshot);
	this.sound.follow(snapshot, this.view);
	if(this.asked) this.showInfo(snapshot.look);
	var game = this;
	snapshot.messages.forEach(function(message){
		if(message.id > game.said){
			game.said = message.id;
			game.notice(message.text);
		}
	});
	if(snapshot.over && $('over').hidden && !this.yard){
		var won = snapshot.winner === snapshot.side;
		$('over_title').textContent = won ? 'You win!' : 'You lose';
		$('over_text').textContent = (snapshot.winner === Sim.RED ? 'The black' : 'The red') + ' queen is dead.' +
			'\n' + this.scoreText(!won);
		$('again').disabled = false;
		$('over').hidden = false;
	}
	this.showAgain(snapshot);
	this.drawPanel(snapshot);
};

//Online the next game starts in the same room, with the same people.
GameController.prototype.showAgain = function(snapshot){
	var again = this.net && snapshot.over && snapshot.again, text = '';
	if(again)
		text = 'The next game in this room starts in ' + again.seconds + (again.seconds === 1 ? ' second' : ' seconds') +
			(again.of > 1 ? ', or when everybody wants to play again (' + again.ready + ' of ' + again.of + ').' : '.');
	else if(this.net && snapshot.over)
		text = 'The next game in this room starts in a moment.';
	$('over_next').hidden = !text;
	if($('over_next').textContent !== text) $('over_next').textContent = text;
};

/*
 * Mouse, touch and keys
 */

GameController.prototype.bindMouse = function(){
	var game = this, canvas = this.view.canvas, pointers = {}, last = null, pinch = 0;
	this.mouse = null;

	function place(event){
		var box = canvas.getBoundingClientRect();
		return {x: event.clientX - box.left, y: event.clientY - box.top};
	}
	function down(){ return Object.keys(pointers); }
	function gap(){
		var ids = down(), a = pointers[ids[0]], b = pointers[ids[1]];
		return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
	}

	canvas.addEventListener('pointerdown', function(event){
		var p = place(event);
		canvas.focus({preventScroll: true});
		if(canvas.setPointerCapture)
			try { canvas.setPointerCapture(event.pointerId); } catch(e){}
		pointers[event.pointerId] = {x: p.x, y: p.y, start: p, moved: false, button: event.button};
		clearTimeout(game.holding);
		game.held = false;
		if(down().length === 2) pinch = gap();
		if(game.tool && event.button === 0) game.useTool(p, true);
		else if(!game.exchange && event.button === 0 && down().length === 1)
			game.holding = setTimeout(function(){ game.held = game.askInfo(p); }, 450);
	});
	canvas.addEventListener('pointermove', function(event){
		var p = place(event), pointer = pointers[event.pointerId];
		if(event.pointerType === 'mouse') game.mouse = p;
		if(!pointer) return;
		var dx = p.x - pointer.x, dy = p.y - pointer.y;
		if(Math.hypot(p.x - pointer.start.x, p.y - pointer.start.y) > 8) pointer.moved = true;
		if(!pointer.moved) return;
		clearTimeout(game.holding);
		if(game.held) return;
		pointer.x = p.x;
		pointer.y = p.y;
		if(down().length === 2){
			var now = gap(), ids = down(), a = pointers[ids[0]], b = pointers[ids[1]];
			a.moved = b.moved = true;
			game.view.zoomTo(game.view.zoom * now / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
			pinch = now;
		} else if(game.tool && pointer.button === 0){
			game.useTool(p);
		} else {
			game.view.scroll(-dx, -dy);
		}
	});
	canvas.addEventListener('pointerup', function(event){
		var pointer = pointers[event.pointerId], p = place(event);
		delete pointers[event.pointerId];
		clearTimeout(game.holding);
		if(game.held){
			game.held = false;
			game.hideInfo();
			last = null;
			return;
		}
		if(!pointer || pointer.moved || pointer.button !== 0 || game.tool) return;
		if(game.exchange){
			var ant = game.view.ownAntAt(p.x, p.y);
			if(ant) game.command({type: 'exchange', id: ant.id});
			game.setExchange(false);
			return;
		}
		//event.timeStamp: when it happened, not when a busy phone got around to it
		var tile = game.view.tileAt(p.x, p.y), time = event.timeStamp, sky = game.view.inSky(p.x, p.y);
		if(tile < 0 && !sky) return;
		var twice = last && time - last.time < 500 && Math.hypot(p.x - last.x, p.y - last.y) < 24;
		//The camera may have moved since the first click: that one counts.
		var who = game.view.antAt(p.x, p.y, 15), id = who ? who.id : null;
		if(twice){
			tile = last.tile;
			id = last.id || id;
			sky = last.sky;
		}
		last = twice ? null : {tile: tile, time: time, x: p.x, y: p.y, id: id, sky: sky};
		if(sky){
			if(twice) game.goThrough();
			return;
		}
		game.view.expect();
		game.command({type: twice ? 'act' : 'move', x: tile % Sim.W, y: Math.floor(tile / Sim.W), ant: id});
	});
	canvas.addEventListener('pointercancel', function(event){
		delete pointers[event.pointerId];
		clearTimeout(game.holding);
		game.held = false;
		game.hideInfo();
	});
	canvas.addEventListener('pointerleave', function(){ game.mouse = null; });
	canvas.addEventListener('contextmenu', function(event){ event.preventDefault(); });
	canvas.addEventListener('wheel', function(event){
		var p = place(event);
		event.preventDefault();
		game.view.zoomTo(game.view.zoom * Math.exp(-event.deltaY * (event.deltaMode ? 0.05 : 0.0015)), p.x, p.y);
	}, {passive: false});

	window.addEventListener('keydown', function(event){
		if(/INPUT|SELECT|TEXTAREA/.test(event.target.tagName) || event.ctrlKey || event.metaKey || event.altKey) return;
		var key = event.key.toLowerCase();
		if(key === 'escape'){
			var open = ['help', 'graphs', 'yard'].filter(function(id){ return !$(id).hidden; })[0];
			if(open === 'yard') game.closeYard();
			else if(open) $(open).hidden = true;
			else if(!$('menu').hidden) $('menu').hidden = !game.is_demo;		//back to the game, if there is one
			else { game.openMore(); game.setTool(null); game.setExchange(false); game.showInvite(false); }
		}
		if(!$('help').hidden){
			if(key === 'arrowleft' || key === 'arrowright') game.showHelp(game.help_page + (key === 'arrowright' ? 1 : -1));
			return;
		}
		if(!$('menu').hidden) return;
		if(/^arrow/.test(key) || 'wasd'.indexOf(key) >= 0){
			game.keys[key] = true;
			event.preventDefault();
		}
		if(key === ' ' && event.target.tagName !== 'BUTTON'){
			game.findMe();
			event.preventDefault();
		}
		if(key === '1' || key === '2') game.command({type: 'recruit', count: key * 5});
		if(key === '3' || key === '4') game.command({type: 'release', half: key === '3'});
		if(key === 'x') game.setExchange(!game.exchange);
		if(key === '+' || key === '=') game.setSpeed(game.speed + 1);
		if(key === '-') game.setSpeed(game.speed - 1);
		if(key === 'p') game.togglePause();
		if(key === 'e') game.command({type: 'eat'});
		if(key === '0') game.toggleAlarm();
	});
	window.addEventListener('keyup', function(event){ delete game.keys[event.key.toLowerCase()]; });
	window.addEventListener('blur', function(){ game.keys = {}; game.mouse = null; });
	//Phones stop pages that are not on the screen. So let somebody else run the
	//game before that, and come back as a guest. Computers just go on.
	function away(){ if(game.net) game.net.suspend(); }
	function back(){ if(game.net) game.net.resume(); }
	document.addEventListener('visibilitychange', function(){
		if(!TOUCH) return;
		if(document.hidden) away(); else back();
	});
	window.addEventListener('pagehide', away);
	window.addEventListener('pagehide', function(){ game.keep(); });
	window.addEventListener('pageshow', back);
	//a friend's link, opened where the game already is: the browser does not load
	//the page again. (Our own changes of the address do not come here.)
	window.addEventListener('hashchange', function(){
		var room = game.roomInLink();
		if(!room || game.net && game.room === room) return;
		game.demo();		//keeps a game against the computer, to go on with later
		game.openMenu();
	});
};

GameController.prototype.scrollCamera = function(now){
	var passed = Math.min(100, now - (this.scrolled || now)), dx = 0, dy = 0, keys = this.keys, m = this.mouse;
	this.scrolled = now;
	if(keys.arrowleft || keys.a) dx--;
	if(keys.arrowright || keys.d) dx++;
	if(keys.arrowup || keys.w) dy--;
	if(keys.arrowdown || keys.s) dy++;
	//the edge of the screen scrolls, as it always did in Open Ant
	if(m && $('menu').hidden && $('help').hidden && $('over').hidden){
		var edge = 14, w = this.view.canvas.width, h = this.view.canvas.height;
		if(m.x < edge) dx--;
		if(m.x > w - edge) dx++;
		if(m.y < edge) dy--;
		if(m.y > h - edge) dy++;
	}
	if(dx || dy) this.view.scroll(dx * passed * 0.7, dy * passed * 0.7);
};

//first: the button just went down. Creatures and weather come one at a time,
//the rest can be painted by dragging.
GameController.prototype.useTool = function(p, first){
	var tile = this.view.tileAt(p.x, p.y);
	if(!first && !/^(food|rock|clear|fill|trail|alarm)$/.test(this.tool))
		return;
	if(tile >= 0)
		this.command({type: 'place', what: this.tool, x: tile % Sim.W, y: Math.floor(tile / Sim.W)});
};

/*
 * Holding the button or a finger on something tells what it is.
 */

var CREATURES = {
	spider: 'Spider. Eats ants of both colonies, and is hard to kill.',
	caterpillar: 'Caterpillar. Harmless. Turns into food when enough ants surround it.',
	sowbug: 'Sow bug. Does nothing but get in the way.',
	antlion: 'Ant lion. Ants that walk into its pit are eaten.'
};

//Returns whether there is something to tell about at a point on the screen.
GameController.prototype.askInfo = function(p){
	if(!this.view.now || this.is_demo) return false;
	var creature = this.view.creatureAt(p.x, p.y), ant = this.view.antAt(p.x, p.y, 26);
	if(!creature && !ant) return false;
	var box = $('info'), w = this.view.canvas.width;
	box.style.left = Math.max(4, Math.min(w - 210, p.x - 100)) + 'px';
	box.style.top = (p.y > 110 ? p.y - 96 : p.y + 40) + 'px';
	if(creature){
		box.textContent = CREATURES[creature];
		box.hidden = false;
	} else {
		this.asked = ant.id;
		this.command({type: 'look', id: ant.id});
	}
	return true;
};

GameController.prototype.showInfo = function(look){
	if(!look || look.id !== this.asked) return;
	$('info').textContent = look.name + '. ' + look.does + '. Health ' + look.health + '%.';
	$('info').hidden = false;
};

GameController.prototype.hideInfo = function(){
	$('info').hidden = true;
	if(this.asked) this.command({type: 'look'});
	this.asked = null;
};

GameController.prototype.toggleAlarm = function(){
	var on = !(this.view.now && this.view.now.alarm);
	this.command({type: 'alarm', on: on});
	this.say(on ? 'Alarm scent: walk where you want guards. Press Alarm again to stop.' : 'You leave no more alarm scent.');
};

/*
 * The panel
 */

//Out of the nest, or home. Whoever runs the game picks the way; the tile is for
//hosts with an older version, and to mark it at once.
GameController.prototype.goThrough = function(){
	var view = this.view, me = view.now && view.now.you, best = null, least = Infinity;
	if(!me) return;
	var place = view.placeOf(me.at), side = view.now.side;
	view.entrances.forEach(function(e){
		var tile = place === 'surface' ? e[1] : e[2];
		if(place === 'surface' ? e[0] !== side : view.placeOf(tile) !== place) return;
		var far = Math.max(Math.abs(tile % Sim.W - me.at % Sim.W), Math.abs(Math.floor(tile / Sim.W) - Math.floor(me.at / Sim.W)));
		if(far < least){
			least = far;
			best = tile;
		}
	});
	//the camera goes to the ant and along with it, wherever we were looking
	if(place === view.view) view.follow = true;
	else this.findMe();
	if(best !== null || place !== 'surface')
		this.command({type: 'act', through: true, x: (best === null ? me.at : best) % Sim.W, y: Math.floor((best === null ? me.at : best) / Sim.W)});
};

GameController.prototype.findMe = function(){
	var now = this.view.now;
	this.view.follow = true;
	if(now && now.you)
		this.view.look(this.view.placeOf(now.you.at), now.you.at);
};

GameController.prototype.openMenu = function(){
	var room = this.roomInLink();
	$('menu_error').textContent = '';
	//who comes with a link wants to join that game, not to start another by mistake
	$('menu').classList.toggle('invited', !!room && this.is_demo);
	$('playing').hidden = $('menu_close').hidden = this.is_demo;
	$('menu').classList.toggle('in_game', !this.is_demo);
	$('menu_text').textContent = this.is_demo ? this.motto : this.net ? 'The match goes on while you are here.' : 'The game is paused.';
	$('exit_game').title = this.net ? 'To the main menu. The others play on without you' :
		this.is_demo || this.options.experiment ? 'To the main menu' : 'To the main menu. There you can continue this game';
	if(!this.is_demo) this.keep();
	this.showKept('quick');
	this.showKept('full');
	$('saved').hidden = $('continue_quick').hidden && $('continue_full').hidden;
	$('menu').hidden = false;
	this.openFriends(false);
	//who was invited only has to give a name
	this.openPart($('menu').classList.contains('invited') ? 'online_part' : null);
	$('last_room').hidden = !this.is_demo || !this.roomName(remember('room'));
};

//one page of How to play
GameController.prototype.showHelp = function(page){
	var tabs = $('help_tabs').children, pages = $('help_pages').children;
	this.help_page = page = (page + tabs.length) % tabs.length;
	for(var i = 0; i < tabs.length; i++){
		tabs[i].classList.toggle('on', i === page);
		tabs[i].setAttribute('aria-selected', i === page);
		pages[i].hidden = i !== page;
	}
	$('help_pages').scrollTop = 0;
};

//One part of the menu at a time, so that it stays short. The same again closes it.
GameController.prototype.openPart = function(id){
	var any = false;
	Array.prototype.forEach.call(document.querySelectorAll('#menu .opener'), function(button){
		var part = $(button.getAttribute('aria-controls')), open = part.id === id && part.hidden;
		part.hidden = !open;
		button.setAttribute('aria-expanded', open);
		any = any || open;
	});
	$('menu').classList.toggle('open', any);
	if(!$('online_part').hidden) this.needPeer();
};

GameController.prototype.openFriends = function(on){
	$('friends_choice').hidden = !on;
	$('friends').setAttribute('aria-expanded', on);
};

//#r-ab12c is a room with two teams, #c2-ab12c one against the computer, and
//#public-1 one of those where quick matches are played
GameController.prototype.roomInLink = function(){
	return this.roomName(window.location.hash.slice(1));
};

GameController.prototype.roomName = function(name){
	return /^((r|c[123])-[a-z0-9]{4,12}|public-[1-8])$/.test(name || '') ? name : null;
};

//The code of a room, or a link that ends with it. People type it in their own way
GameController.prototype.joinFriend = function(){
	var text = $('friend_link').value.split('#').pop().trim().toLowerCase().replace(/[\s_\u2010-\u2015-]+/g, '-'), room = this.roomName(text);
	$('menu_error').textContent = room ? '' : 'That is not the code of a room. A code looks like r-ab23cde.';
	if(!room) return;
	$('friend_link').value = '';
	this.startOnline(room, true);
};

GameController.prototype.newRoom = function(together){
	var letters = 'abcdefghjkmnpqrstuvwxyz23456789', name = '';
	for(var i = 0; i < 7; i++) name += letters[Math.floor(Math.random() * letters.length)];
	this.startOnline((together ? 'c' + $('level').value : 'r') + '-' + name);
};

//what the game tells by itself. The Notices button turns it off
GameController.prototype.notice = function(text){
	if(this.notices) this.say(text);
};

//also answers to a button of the panel or the menu, which are always shown
GameController.prototype.say = function(text){
	var box = $('messages'), line = document.createElement('div'), close = document.createElement('button');
	line.textContent = words(text);
	close.textContent = '\u00d7';
	close.title = 'Close';
	close.setAttribute('aria-label', 'Close');
	close.addEventListener('click', function(){ if(line.parentNode) line.parentNode.removeChild(line); });
	line.appendChild(close);
	box.appendChild(line);
	while(box.children.length > 3) box.removeChild(box.firstChild);
	setTimeout(function(){
		if(line.parentNode) line.parentNode.removeChild(line);
	}, 7000);
};

GameController.prototype.setTool = function(tool){
	this.tool = tool;
	Array.prototype.forEach.call(document.querySelectorAll('#tools button'), function(button){
		button.classList.toggle('on', button.getAttribute('data-tool') === tool);
	});
};

GameController.prototype.setExchange = function(on){
	this.exchange = this.view.exchange = on;
	$('exchange').classList.toggle('on', on);
	$('ants_button').classList.toggle('on', on);
	if(on) this.say('Click on the ant you want to be.');
};

GameController.prototype.togglePause = function(){
	if(this.net || this.is_demo) return;
	this.paused = !this.paused;
	this.refreshToggles();
};

//Slower and faster, only alone: everybody in a room shares one time.
GameController.prototype.setSpeed = function(speed){
	if(this.net || this.is_demo) return;
	this.speed = Math.max(0, Math.min(SPEEDS.length - 1, speed));
	remember('speed', this.speed);
	this.refreshToggles();
};

GameController.prototype.refreshToggles = function(){
	$('speed').textContent = 'Speed\u00a0' + SPEEDS[this.speed][0] + '\u00d7';
	$('speed').classList.toggle('on', this.speed !== 1);
	$('pause').classList.toggle('on', this.paused);
	this.showMore();
	$('paused').hidden = !this.paused;
	$('scent').classList.toggle('on', this.view.show_scent);
	$('music').classList.toggle('on', !!this.playing);
	$('sound').classList.toggle('on', this.sound.on);
	$('notices').classList.toggle('on', this.notices);
};

GameController.prototype.bindPanel = function(){
	var game = this, view = this.view;
	function click(id, work){ $(id).addEventListener('click', work); }
	function queen(side){
		return function(){
			var at = view.now.colonies[side].queen_at;
			if(at < 0) return game.say('There is no ' + (side ? 'red' : 'black') + ' queen here.');
			view.follow = false;
			view.look(view.placeOf(at), at);
		};
	}
	function nest(side){
		return function(){
			var e = view.entrances.filter(function(e){ return e[0] === side; })[0];
			if(!e) return game.say('There is no ' + (side ? 'red' : 'black') + ' nest here.');
			view.follow = false;
			view.look('surface', e[1]);
		};
	}

	click('help_button', function(){ $('help').hidden = false; });
	Array.prototype.forEach.call($('help_tabs').children, function(tab, i){ tab.addEventListener('click', function(){ game.showHelp(i); }); });
	this.showHelp(0);
	['help_close', 'help_cross'].forEach(function(id){ click(id, function(){ $('help').hidden = true; }); });
	click('experiment', function(){ if(!game.net) game.startLocal({experiment: true}); });
	click('map', function(){ view.overview(); });
	click('black_nest', nest(0));
	click('red_nest', nest(1));
	click('yellow_ant', function(){
		view.zoom = Math.max(1, view.zoom);
		game.findMe();
	});
	click('spider', function(){
		if(!view.spider) return game.say('There is no spider right now. Enjoy it while it lasts.');
		view.follow = false;
		view.look('surface', Math.floor(view.spider.y / Sim.TILE) * Sim.W + Math.floor(view.spider.x / Sim.TILE));
	});
	click('black_queen', queen(0));
	click('red_queen', queen(1));

	click('recruit5', function(){ game.command({type: 'recruit', count: 5}); });
	click('recruit10', function(){ game.command({type: 'recruit', count: 10}); });
	click('attack', function(){ game.command({type: 'attack'}); });
	click('release', function(){ game.command({type: 'release'}); });
	click('release_half', function(){ game.command({type: 'release', half: true}); });
	click('eat', function(){ game.command({type: 'eat'}); });
	click('alarm', function(){ game.toggleAlarm(); });
	click('sound', function(){
		game.sound.setOn(!game.sound.on);
		remember('sound', game.sound.on ? 'on' : 'off');
		game.refreshToggles();
	});
	click('notices', function(){
		game.notices = !game.notices;
		remember('notices', game.notices ? 'on' : 'off');
		$('messages').textContent = '';
		game.refreshToggles();
	});
	click('auto_jobs', function(){ game.command({type: 'auto', what: 'jobs', on: !(view.now && view.now.auto[0])}); });
	click('auto_caste', function(){ game.command({type: 'auto', what: 'caste', on: !(view.now && view.now.auto[1])}); });
	click('dig_hole', function(){ game.command({type: 'dig'}); });
	click('put_down', function(){ game.command({type: 'put'}); });
	click('door', function(){
		if(view.now && view.now.landing) game.command({type: 'dig'});
		else game.goThrough();
	});
	view.hint = words('Double-click up here to go outside');
	click('exchange', function(){ game.setExchange(!game.exchange); });
	click('scent', function(){
		view.show_scent = !view.show_scent;
		view.scent = [];
		game.command({type: 'scent', on: view.show_scent});
		game.refreshToggles();
	});
	click('music', function(){
		game.audio = game.audio || new Audio('music/theme.mp3');
		game.audio.loop = true;
		game.audio.volume = 0.3;		//not louder than what the ants hear
		game.playing = !game.playing;
		if(game.playing){
			var started = game.audio.play();
			if(started) started.catch(function(){
				game.playing = false;
				game.refreshToggles();
				game.say('This browser can not play the music.');
			});
		} else {
			game.audio.pause();
		}
		game.refreshToggles();
	});
	click('pause', function(){ game.togglePause(); });
	click('speed', function(){ game.setSpeed((game.speed + 1) % SPEEDS.length); });
	this.motto = $('menu_text').textContent;
	['menu_button', 'panel_menu'].forEach(function(id){ click(id, function(){ if(!game.is_demo) game.openMenu(); }); });

	['resume', 'menu_close'].forEach(function(id){ click(id, function(){ $('menu').hidden = true; }); });
	click('exit_game', function(){ game.leave(); });
	click('play', function(){
		game.startLocal({level: [0.6, 1, 1.35][$('level').value - 1]});
	});
	click('full', function(){
		game.startFull({level: [0.6, 1, 1.35][$('level').value - 1]});
	});
	click('continue_quick', function(){ game.goOn('quick'); });
	click('continue_full', function(){ game.goOn('full'); });
	click('quick', function(){ game.startOnline(null); });
	Array.prototype.forEach.call(document.querySelectorAll('#menu .opener'), function(button){
		button.addEventListener('click', function(){ game.openPart(button.getAttribute('aria-controls')); });
	});
	//how strong the computer is can be chosen in two places, and is the same
	Array.prototype.forEach.call(document.querySelectorAll('.level'), function(choice, i, all){
		choice.value = remember('level') || '2';
		choice.addEventListener('change', function(){
			remember('level', choice.value);
			Array.prototype.forEach.call(all, function(other){ other.value = choice.value; });
		});
	});
	click('friends', function(){ game.openFriends($('friends_choice').hidden); });
	click('friends_teams', function(){ game.newRoom(false); });
	click('friends_together', function(){ game.newRoom(true); });
	click('join', function(){ game.startOnline(game.roomInLink(), true); });
	click('friend_join', function(){ game.joinFriend(); });
	$('friend_link').addEventListener('keydown', function(event){ if(event.key === 'Enter') game.joinFriend(); });
	click('last_room', function(){ game.startOnline(game.roomName(remember('room')), true); });
	click('not_join', function(){ game.leave(); });
	click('waiting_play', function(){
		$('waiting').hidden = true;
		if(game.net) game.net.play();
	});
	click('waiting_reload', function(){
		if(!window.OpenAntApp) return window.location.reload();
		game.leave();		//there the menu has the new version
		window.OpenAntApp.check();
	});
	click('menu_experiment', function(){ game.startLocal({experiment: true}); });
	click('menu_help', function(){ $('help').hidden = false; });
	click('again', function(){
		if(game.net){
			game.net.playAgain();
			$('again').disabled = true;
		} else if(game.options.full) game.startFull(game.options);
		else game.startLocal(game.options);
	});
	//online the next game in the room comes soon
	click('over_menu', function(){ if(game.net) game.openMenu(); else game.leave(); });
	click('waiting_leave', function(){ game.leave(); });
	click('invite', function(){ game.showInvite($('room').hidden); });
	click('room_close', function(){ game.showInvite(false); });
	click('copy', function(){
		$('room_link').select();
		var done = function(){
			game.showInvite(false);
			game.say('Copied. Send it to your friends' + (TOUCH ? ', then come back here: they can only join while this page is on your screen.' : '. Keep this page open, in the background is fine.'));
		};
		if(navigator.clipboard) navigator.clipboard.writeText($('room_link').value).then(done, function(){});
		else if(document.execCommand('copy')) done();
	});
	Array.prototype.forEach.call(document.querySelectorAll('#tools button'), function(button){
		button.addEventListener('click', function(){
			var tool = button.getAttribute('data-tool');
			game.setTool(game.tool === tool ? null : tool);
		});
	});

	this.jobs = new Triangle($('behavior'), [['forage', 'Forage'], ['dig', 'Dig'], ['nurse', 'Nurse']], function(shares){
		shares.type = 'behavior';
		game.command(shares);
	});
	this.caste = new Triangle($('caste'), [['worker', 'Worker'], ['soldier', 'Soldier'], ['breeder', 'Breeder']], function(shares){
		shares.type = 'caste';
		game.command(shares);
	});
	this.bindSets('jobs', this.jobs, [[80, 5, 15], [40, 40, 20], [5, 10, 85]]);
	this.bindSets('caste', this.caste, [[90, 10, 0], [30, 70, 0], [40, 10, 50]]);
	this.bindMarks();
	this.bindMore();
	this.bindGraphs();
	this.bindYard();
	this.bindPages();

	var small = $('small_map');
	function tileAt(event){
		var box = small.getBoundingClientRect();
		var x = Math.floor((event.clientX - box.left) / box.width * Sim.W), y = Math.floor((event.clientY - box.top) / box.height * Sim.H * 2);
		return Math.max(0, Math.min(Sim.H * 2 - 1, y)) * Sim.W + Math.max(0, Math.min(Sim.W - 1, x));
	}
	function jump(event){
		var tile = tileAt(event);
		view.follow = false;
		view.look(view.placeOf(tile), tile);
	}
	//as in SimAnt, the map also takes orders
	function send(event){
		var tile = tileAt(event);
		game.command({type: 'move', x: tile % Sim.W, y: Math.floor(tile / Sim.W)});
		game.say('Your ant is on its way there.');
	}
	var pressed = 0, from = null;
	small.addEventListener('pointerdown', function(event){
		if(small.setPointerCapture) try { small.setPointerCapture(event.pointerId); } catch(e){}
		if(event.button === 2 || event.shiftKey) return send(event);
		jump(event);
		from = event;
		clearTimeout(pressed);
		if(event.pointerType !== 'mouse') pressed = setTimeout(function(){ send(from); }, 600);
	});
	small.addEventListener('pointermove', function(event){
		if(!(event.buttons & 1) || event.shiftKey) return;
		if(from && Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) > 6) clearTimeout(pressed);
		jump(event);
	});
	['pointerup', 'pointercancel'].forEach(function(name){ small.addEventListener(name, function(){ clearTimeout(pressed); }); });
	small.addEventListener('contextmenu', function(event){ event.preventDefault(); });

	$('name').value = remember('name') || 'Ant ' + (10 + Math.floor(Math.random() * 90));
};

//The buttons Recruit and More open a few others above them. One at a time, and
//any click elsewhere closes it, so that nothing stays in front of the world.
GameController.prototype.openMore = function(id){
	['ants', 'game'].forEach(function(which){
		var open = which === id && $(which + '_more').hidden;
		$(which + '_more').hidden = !open;
		$(which === 'ants' ? 'ants_button' : 'more_button').setAttribute('aria-expanded', open);
	});
};

//something in there is switched on
GameController.prototype.showMore = function(){
	$('more_button').classList.toggle('on', ['alarm', 'scent', 'pause', 'speed'].some(function(id){
		return !$(id).hidden && $(id).classList.contains('on');
	}));
};

GameController.prototype.bindMore = function(){
	var game = this;
	$('ants_button').addEventListener('click', function(){ game.openMore('ants'); });
	$('more_button').addEventListener('click', function(){ game.openMore('game'); });
	document.addEventListener('pointerdown', function(event){
		if(!event.target.closest || !event.target.closest('.more, .opens')) game.openMore();
	}, true);
	//chosen. Only the speed is something to press more than once
	[].forEach.call(document.querySelectorAll('.more .button'), function(button){
		if(button.id !== 'speed') button.addEventListener('click', function(){ game.openMore(); });
	});
	$('paused').addEventListener('click', function(){ game.togglePause(); });
};

//The small lines on the yellow bar and on that of your colony.
GameController.prototype.showMarks = function(snapshot){
	var side = snapshot.side, now = performance.now(), health = snapshot.colonies[side].health, marks = this.marks;
	$('tube_black').classList.toggle('moves', side === 0);
	$('tube_red').classList.toggle('moves', side === 1);
	['tube_you', side ? 'tube_red' : 'tube_black'].forEach(function(id, i){
		$(id).querySelector('.mark').style.left = marks[i] + '%';
		$(id).title = i ? 'Drag the line: when your colony is weaker than that, you are told' : 'Drag the line: when you are weaker than that, another ant comes to feed you';
	});
	//whoever runs the game has to know. It may be another one by now
	if(snapshot.mark !== marks[0] && now - this.marked > 1000){
		this.marked = now;
		this.command({type: 'mark', at: marks[0]});
	}
	if(!this.is_demo && !snapshot.landing && snapshot.colonies[side].queen && health < marks[1]){
		if(!this.warned || now - this.warned > 60000){
			this.warned = now;
			this.notice('Your colony is hungry. Find food!');
		}
	} else if(health > marks[1] + 5){
		this.warned = 0;
	}
};

GameController.prototype.bindMarks = function(){
	var game = this;
	['tube_you', 'tube_black', 'tube_red'].forEach(function(id, i){
		//held: how far from the line it was taken, or null when it is not held
		var tube = $(id), mark = tube.querySelector('.mark'), which = i ? 1 : 0, held = null;
		function set(value){
			game.marks[which] = Math.max(0, Math.min(which ? 100 : Sim.MOST_MARK, Math.round(value)));
			remember('mark' + which, game.marks[which]);
			mark.style.left = game.marks[which] + '%';
			game.warned = 0;
		}
		function drag(event){
			var box = tube.querySelector('.bar').getBoundingClientRect();
			set((event.clientX - held - box.left) / box.width * 100);
		}
		tube.addEventListener('pointerdown', function(event){
			var line = mark.getBoundingClientRect(), on_line = event.target === mark;
			//a finger beside the line swipes the panel. A mouse can click anywhere on the bar
			if(!tube.classList.contains('moves') || !on_line && event.pointerType === 'touch') return;
			held = on_line ? event.clientX - line.left - line.width / 2 : 0;
			if(tube.setPointerCapture) try { tube.setPointerCapture(event.pointerId); } catch(e){}
			drag(event);
		});
		tube.addEventListener('pointermove', function(event){ if(held !== null) drag(event); });
		['pointerup', 'pointercancel'].forEach(function(name){
			tube.addEventListener(name, function(){ held = null; });
		});
	});
	$('tube_you').classList.add('moves');
};

//The buttons 1, 2 and 3 of a triangle. A click goes to that setting; holding the
//button, or Shift, keeps the present one there. They are remembered.
GameController.prototype.bindSets = function(name, triangle, sets){
	var game = this;
	try { sets = JSON.parse(remember('sets.' + name)) || sets; } catch(e){}
	Array.prototype.forEach.call($(name + '_sets').children, function(button, i){
		var timer = 0, kept = false;
		function keep(){
			var shares = triangle.shares;
			if(!shares) return;
			kept = true;
			sets[i] = triangle.names.map(function(corner){ return Math.round(shares[corner[0]]); });
			remember('sets.' + name, JSON.stringify(sets));
			game.say('Button ' + (i + 1) + ' now keeps this setting.');
		}
		button.addEventListener('pointerdown', function(){
			kept = false;
			clearTimeout(timer);
			timer = setTimeout(keep, 600);
		});
		['pointerup', 'pointerleave', 'pointercancel'].forEach(function(type){ button.addEventListener(type, function(){ clearTimeout(timer); }); });
		button.addEventListener('contextmenu', function(event){ event.preventDefault(); });
		button.addEventListener('click', function(event){
			if(event.shiftKey && !kept) keep();
			else if(!kept) triangle.set(sets[i]);
			kept = false;
		});
	});
};

//On a phone the panel is a strip that can be dragged, sideways or, when the phone
//lies on its side, up and down. The buttons at its ends turn to the next part
//that does not fit on the screen, or back.
GameController.prototype.bindPages = function(){
	var panel = $('panel'), back = $('panel_back'), on = $('panel_on');
	function upright(){ return panel.scrollWidth > panel.clientWidth + 2; }
	function place(){ return upright() ? panel.scrollLeft : panel.scrollTop; }
	function size(){ return upright() ? panel.clientWidth : panel.clientHeight; }
	function all(){ return upright() ? panel.scrollWidth : panel.scrollHeight; }
	//the parts of the panel in order: where they begin and end
	function parts(){
		var wide = upright(), corner = panel.getBoundingClientRect(), start = (wide ? corner.left : corner.top) - place();
		return Array.prototype.map.call(panel.children, function(part){
			var box = part.getBoundingClientRect();
			return {from: (wide ? box.left : box.top) - start, to: (wide ? box.right : box.bottom) - start};
		}).sort(function(a, b){ return a.from - b.from; });
	}
	function turn(way){
		var width = size(), at = place(), margin = 5, to;
		if(way > 0){
			var next = parts().filter(function(part){ return part.to > at + width + 1; })[0];
			to = next ? next.from - margin : at;
			if(to <= at + 1) to = at + width;		//wider than the screen
		} else {
			//what ends right before this page goes to the right edge
			var last = parts().filter(function(part){ return part.from < at - 1; }).pop();
			to = last ? last.to + margin - width : 0;
			if(to >= at - 1) to = at - width;
			//a page begins with a whole part
			var first = parts().filter(function(part){ return part.from >= to; })[0];
			if(first && first.from - margin < at - 1) to = first.from - margin;
		}
		to = Math.max(0, Math.min(all() - width, to));
		panel.scrollTo(upright() ? {left: to, behavior: 'smooth'} : {top: to, behavior: 'smooth'});
	}
	function show(){
		back.disabled = place() < 3;
		on.disabled = place() > all() - size() - 3;
	}
	back.addEventListener('click', function(){ turn(-1); });
	on.addEventListener('click', function(){ turn(1); });
	panel.addEventListener('scroll', show);
	window.addEventListener('resize', show);
	show();
};

/*
 * A control in the shape of a triangle, with a choice in every corner. The
 * closer the knob is to a corner, the more ants do or become that.
 */

var CORNERS = [{x: 60, y: 16}, {x: 14, y: 82}, {x: 106, y: 82}];

//names: [key, label] of each corner. changed(shares) gets percentages by key
function Triangle(canvas, names, changed){
	this.canvas = canvas;
	this.names = names;
	this.changed = changed;
	this.shares = null;
	this.touched = 0;
	var triangle = this;
	function set(event){
		var box = canvas.getBoundingClientRect(), a = CORNERS[0], b = CORNERS[1], c = CORNERS[2];
		var x = (event.clientX - box.left) * canvas.width / box.width, y = (event.clientY - box.top) * canvas.height / box.height;
		var area = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
		var first = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / area;
		var second = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / area;
		triangle.set([Math.max(0, first), Math.max(0, second), Math.max(0, 1 - first - second)]);
	}
	canvas.addEventListener('pointerdown', function(event){
		if(canvas.setPointerCapture) try { canvas.setPointerCapture(event.pointerId); } catch(e){}
		set(event);
	});
	canvas.addEventListener('pointermove', function(event){ if(event.buttons) set(event); });
	canvas.addEventListener('keydown', function(event){
		var now = names.map(function(name){ return triangle.shares ? triangle.shares[name[0]] : 33; });
		if(event.key === 'ArrowUp') now[0] += 8;
		else if(event.key === 'ArrowDown') now[0] = Math.max(0, now[0] - 8);
		else if(event.key === 'ArrowLeft') now[1] += 8;
		else if(event.key === 'ArrowRight') now[2] += 8;
		else return;
		event.preventDefault();
		event.stopPropagation();
		triangle.set(now);
	});
}

Triangle.prototype.set = function(values){
	var sum = values[0] + values[1] + values[2], shares = this.shares = {}, out = {};
	if(!(sum > 0)) return;
	this.names.forEach(function(name, i){ out[name[0]] = shares[name[0]] = 100 * values[i] / sum; });
	this.touched = performance.now();
	this.changed(out);
	this.draw();
};

//Teammates share these controls, and the ants change them on Auto.
Triangle.prototype.follow = function(shares){
	if(this.shares && performance.now() - this.touched < 1500) return;
	this.shares = shares;
	this.draw();
};

Triangle.prototype.draw = function(){
	var canvas = this.canvas, c = canvas.getContext('2d'), shares = this.shares, x = 0, y = 0;
	c.clearRect(0, 0, canvas.width, canvas.height);
	c.beginPath();
	CORNERS.forEach(function(corner, i){ c[i ? 'lineTo' : 'moveTo'](corner.x, corner.y); });
	c.closePath();
	c.fillStyle = '#a9a9a9';
	c.fill();
	c.strokeStyle = '#555';
	c.lineWidth = 2;
	c.stroke();
	c.font = 'bold 10px Arial, sans-serif';
	c.fillStyle = '#111';
	this.names.forEach(function(name, i){
		c.textAlign = ['center', 'left', 'right'][i];
		c.fillText(name[1] + ' ' + Math.round(shares[name[0]]) + '%', [60, 1, 120][i], i ? 96 : 10);
		x += CORNERS[i].x * shares[name[0]] / 100;
		y += CORNERS[i].y * shares[name[0]] / 100;
	});
	c.beginPath();
	c.arc(x, y, 6, 0, 2 * Math.PI);
	c.fillStyle = '#222';
	c.fill();
	c.strokeStyle = '#eee';
	c.stroke();
};

GameController.prototype.drawPanel = function(snapshot){
	var now = performance.now();
	if(this.drawn && now - this.drawn < 180) return;
	this.drawn = now;
	this.view.drawMap($('small_map'));

	this.jobs.follow(snapshot.behavior);
	this.caste.follow(snapshot.caste);
	$('auto_jobs').classList.toggle('on', snapshot.auto[0]);
	$('auto_caste').classList.toggle('on', snapshot.auto[1]);
	$('alarm').classList.toggle('on', snapshot.alarm);
	this.showMore();

	var you = snapshot.you, side = snapshot.side;
	function bar(id, value){
		$(id).firstElementChild.style.width = Math.max(0, Math.min(100, value)) + '%';
		$(id).title = Math.round(value) + '%';
	}
	bar('health_you', you ? Math.min(you.energy, you.hp) : 0);
	bar('health_black', snapshot.colonies[0].health);
	bar('health_red', snapshot.colonies[1].health);
	this.showMarks(snapshot);
	snapshot.colonies.forEach(function(colony, s){
		$('workers' + s).textContent = colony.workers;
		$('fighters' + s).textContent = colony.soldiers;
		$('breeders' + s).textContent = colony.breeders;
		$('brood' + s).textContent = colony.brood;
		$('food' + s).textContent = colony.food;
		$('queen' + s).textContent = colony.queen + '%';
		$('side' + s).classList.toggle('mine', s === side && !this.is_demo);
	}, this);
	$('breeders_row').hidden = !this.yard && !snapshot.colonies[0].breeders && !snapshot.colonies[1].breeders;
	$('you_text').textContent = !you ? (snapshot.colonies[side].queen ? 'Waiting for a new yellow ant...' : '') :
		snapshot.landing ? 'Find a good place for your nest, then press Dig hole.' :
		(you.kind === Sim.QUEEN ? 'You are the queen. ' : '') +
		(you.hp < 100 ? 'Health ' + you.hp + '%. ' : '') +
		(you.energy < 50 ? (you.food ? 'You are hungry: press Eat. ' : words('You are hungry: double-click on food to eat. ')) : '') +
		(you.food ? 'Carrying food. ' : you.holds ? 'Carrying ' + (you.holds === 'rock' ? 'a rock. ' : 'the young. ') : '') +
		(you.followers ? you.followers + ' following. ' : '') + (you.raiders ? you.raiders + ' attacking. ' : '');
	$('put_down').hidden = !you || !you.holds;
	//the way out, or home. A young queen without a nest has to dig one first
	var door = snapshot.landing ? 'Dig hole' : you && this.view.placeOf(you.at) !== 'surface' ? 'Exit Nest' : 'Enter Nest';
	if($('door').textContent !== door){
		$('door').textContent = door;
		$('door').title = {'Dig hole': 'Start your nest right where you are', 'Exit Nest': 'Go outside by the closest entrance', 'Enter Nest': 'Go home into your nest'}[door];
	}
	$('door').disabled = !you || door === 'Enter Nest' && !this.view.entrances.some(function(e){ return e[0] === side; });
	$('attack').hidden = !you || !you.followers;
	$('release').disabled = $('release_half').disabled = !you || !(you.followers || you.raiders);
};
