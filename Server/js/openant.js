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
	this.paused = false;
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
		Array.prototype.forEach.call(document.querySelectorAll('#help li b'), function(part){
			part.textContent = words(part.textContent);
		});
		Array.prototype.forEach.call(document.querySelectorAll('#help li'), function(line){
			line.lastChild.nodeValue = words(line.lastChild.nodeValue);
		});
	}
	View.load(function(images){
		game.view = new View(game.viewport, images);
		game.parent.add_object(game.view);
		game.bindMouse();
		game.bindPanel();
		game.demo();
		game.openMenu();
		$('loading').hidden = true;
	}, function(file){
		$('loading').textContent = 'Could not load ' + file + '. Please reload the page.';
	});
};

/*
 * Starting and stopping
 */

GameController.prototype.stop = function(){
	if(this.net) this.net.close();
	this.net = this.sim = null;
	this.paused = false;
	this.said = 0;
	this.setTool(null);
	this.setExchange(false);
	this.view.reset();
	$('over').hidden = true;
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

GameController.prototype.startLocal = function(options){
	this.stop();
	this.is_demo = false;
	this.options = options;
	this.sim = new Sim(options);
	this.sim.addPlayer('me', Sim.BLACK, 'You');
	this.startClock();
	$('tools').hidden = !options.experiment;
	$('menu').hidden = true;
	if(options.experiment){
		//most tools work on the surface
		this.view.follow = false;
		this.view.look('surface', 16 * Sim.W + 16);
	}
	if(options.experiment)
		this.say('Pick a tool, then click on the map.');
	else
		this.say('Click to walk. Double-click to pick up food, dig, or go through an entrance.');
};

GameController.prototype.startClock = function(){
	this.next = performance.now();
	this.seen = null;
};

GameController.prototype.startOnline = function(room){
	if(typeof Peer === 'undefined'){
		this.say('Playing online is not available.');
		return;
	}
	this.stop();
	this.is_demo = false;
	var game = this, name = Net.cleanName($('name').value);
	remember('name', name);
	$('menu').hidden = true;
	$('waiting').hidden = false;
	$('waiting_text').textContent = room ? 'Entering the room...' : 'Looking for a game...';
	document.body.classList.add('online');
	this.net = new Net({
		room: room,
		name: name,
		peer: window.OPENANT_PEER,
		on: {
			status: function(text){
				$('waiting').hidden = false;
				$('waiting_text').textContent = text;
			},
			snapshot: function(snapshot){
				$('waiting').hidden = true;
				game.take(snapshot);
			},
			role: function(host){ game.is_host = host; },
			room: function(name, is_public){ game.showRoom(name, is_public); },
			failed: function(text){
				game.demo();
				game.openMenu();
				$('menu_error').textContent = text;
			}
		}
	});
};

//Also called when the game moves to another host. The box only opens by itself
//the first time; the Invite button brings it back whenever it is wanted.
GameController.prototype.showRoom = function(name, is_public){
	$('invite').hidden = is_public;
	if(this.room !== name) this.showInvite(!is_public);
	this.room = name;
	if(!is_public){
		$('room_link').value = window.location.href.split('#')[0] + '#' + name;
		window.history.replaceState(null, '', '#' + name);
	}
};

GameController.prototype.showInvite = function(on){
	$('room').hidden = !on;
	$('invite').classList.toggle('on', on);
};

GameController.prototype.leave = function(){
	window.history.replaceState(null, '', window.location.href.split('#')[0]);
	this.demo();
	this.openMenu();
};

GameController.prototype.command = function(command){
	if(this.is_demo) return;
	if(this.net) this.net.command(command);
	else if(this.sim) this.sim.command('me', command);
};

//Prime calls this before every frame.
GameController.prototype.run = function(){
	if(!this.view)
		return;
	var now = performance.now();
	if(this.sim){
		//constant game speed, whatever the speed of the graphics
		var step = 1000 / Sim.TPS, ticks = 0;
		if(this.paused || !$('help').hidden || (!$('menu').hidden && !this.is_demo)) this.next = now + step;
		while(this.next <= now && ticks < 5){
			this.sim.tick();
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
	}
	this.scrollCamera(now);
};

GameController.prototype.take = function(snapshot){
	var restarted = this.view.now && snapshot.tick < this.view.now.tick;
	if(restarted){
		this.said = 0;
		$('over').hidden = true;
		this.view.follow = true;
	}
	//somebody came in: the link has done its work
	if(this.net && snapshot.players.length > this.company) this.showInvite(false);
	this.company = snapshot.players.length;
	this.view.take(snapshot, performance.now());
	if(this.is_demo)
		return this.drawPanel(snapshot);
	var game = this;
	snapshot.messages.forEach(function(message){
		if(message.id > game.said){
			game.said = message.id;
			game.say(message.text);
		}
	});
	if(snapshot.over && $('over').hidden){
		var won = snapshot.winner === snapshot.side;
		$('over_title').textContent = won ? 'You win!' : 'You lose';
		$('over_text').textContent = (snapshot.winner === Sim.RED ? 'The black' : 'The red') + ' queen is dead.' +
			(this.net ? ' A new game starts in a moment.' : '');
		$('again').hidden = !!this.net;
		$('over').hidden = false;
	}
	this.drawPanel(snapshot);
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
		if(down().length === 2) pinch = gap();
		if(game.tool && event.button === 0) game.useTool(p);
	});
	canvas.addEventListener('pointermove', function(event){
		var p = place(event), pointer = pointers[event.pointerId];
		if(event.pointerType === 'mouse') game.mouse = p;
		if(!pointer) return;
		var dx = p.x - pointer.x, dy = p.y - pointer.y;
		if(Math.hypot(p.x - pointer.start.x, p.y - pointer.start.y) > 8) pointer.moved = true;
		if(!pointer.moved) return;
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
		if(!pointer || pointer.moved || pointer.button !== 0 || game.tool) return;
		if(game.exchange){
			var ant = game.view.ownAntAt(p.x, p.y);
			if(ant) game.command({type: 'exchange', id: ant.id});
			game.setExchange(false);
			return;
		}
		//event.timeStamp: when it happened, not when a busy phone got around to it
		var tile = game.view.tileAt(p.x, p.y), time = event.timeStamp;
		if(tile < 0) return;
		var twice = last && time - last.time < 500 && Math.hypot(p.x - last.x, p.y - last.y) < 24;
		//The camera may have moved since the first click: that one counts.
		if(twice) tile = last.tile;
		last = twice ? null : {tile: tile, time: time, x: p.x, y: p.y};
		game.view.follow = true;
		game.command({type: twice ? 'act' : 'move', x: tile % Sim.W, y: Math.floor(tile / Sim.W)});
	});
	canvas.addEventListener('pointercancel', function(event){ delete pointers[event.pointerId]; });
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
			if(!$('help').hidden) $('help').hidden = true;
			else { game.setTool(null); game.setExchange(false); game.showInvite(false); }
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
		if(key === 'p') game.togglePause();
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
	window.addEventListener('pageshow', back);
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

GameController.prototype.useTool = function(p){
	var tile = this.view.tileAt(p.x, p.y);
	if(tile >= 0)
		this.command({type: 'place', what: this.tool, x: tile % Sim.W, y: Math.floor(tile / Sim.W)});
};

/*
 * The panel
 */

GameController.prototype.findMe = function(){
	var now = this.view.now;
	this.view.follow = true;
	if(now && now.you)
		this.view.look(this.view.placeOf(now.you.at), now.you.at);
};

GameController.prototype.openMenu = function(){
	var room = this.roomInLink();
	$('menu_error').textContent = '';
	$('join').hidden = !room;
	$('resume').hidden = this.is_demo;
	$('menu').hidden = false;
	$('friends_choice').hidden = true;
};

//#r-ab12c is a room with two teams, #c2-ab12c one against the computer
GameController.prototype.roomInLink = function(){
	var name = window.location.hash.slice(1);
	return /^(r|c[123])-[a-z0-9]{4,12}$/.test(name) ? name : null;
};

GameController.prototype.newRoom = function(together){
	var letters = 'abcdefghjkmnpqrstuvwxyz23456789', name = '';
	for(var i = 0; i < 7; i++) name += letters[Math.floor(Math.random() * letters.length)];
	this.startOnline((together ? 'c' + $('level').value : 'r') + '-' + name);
};

GameController.prototype.say = function(text){
	var box = $('messages'), line = document.createElement('div');
	line.textContent = words(text);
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
	if(on) this.say('Click on the ant you want to be.');
};

GameController.prototype.togglePause = function(){
	if(this.net || this.is_demo) return;
	this.paused = !this.paused;
	this.refreshToggles();
};

GameController.prototype.refreshToggles = function(){
	$('pause').classList.toggle('on', this.paused);
	$('paused').hidden = !this.paused;
	$('scent').classList.toggle('on', this.view.show_scent);
	$('music').classList.toggle('on', !!this.playing);
};

GameController.prototype.bindPanel = function(){
	var game = this, view = this.view;
	function click(id, work){ $(id).addEventListener('click', work); }
	function queen(side){
		return function(){
			view.follow = false;
			view.look(side ? 'red' : 'black', view.now.colonies[side].queen_at);
		};
	}
	function nest(side){
		return function(){
			var e = view.entrances.filter(function(e){ return e[0] === side; })[0];
			view.follow = false;
			view.look('surface', e[1]);
		};
	}

	click('help_button', function(){ $('help').hidden = false; });
	click('help_close', function(){ $('help').hidden = true; });
	click('experiment', function(){ game.startLocal({experiment: true}); });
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
	click('dig_hole', function(){ game.command({type: 'dig'}); });
	click('exchange', function(){ game.setExchange(!game.exchange); });
	click('scent', function(){
		view.show_scent = !view.show_scent;
		view.scent = [];
		game.command({type: 'scent', on: view.show_scent});
		game.refreshToggles();
	});
	click('music', function(){
		game.audio = game.audio || new Audio('music/theme.ogg');
		game.audio.loop = true;
		game.audio.volume = 0.5;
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
	click('menu_button', function(){ if(game.net) game.leave(); else game.openMenu(); });

	click('resume', function(){ $('menu').hidden = true; });
	click('play', function(){
		remember('level', $('level').value);
		game.startLocal({level: [0.6, 1, 1.35][$('level').value - 1]});
	});
	click('quick', function(){ game.startOnline(null); });
	click('friends', function(){ $('friends_choice').hidden = !$('friends_choice').hidden; });
	click('friends_teams', function(){ game.newRoom(false); });
	click('friends_together', function(){ game.newRoom(true); });
	click('join', function(){ game.startOnline(game.roomInLink()); });
	click('menu_experiment', function(){ game.startLocal({experiment: true}); });
	click('menu_help', function(){ $('help').hidden = false; });
	click('again', function(){ game.startLocal(game.options); });
	click('over_menu', function(){ game.leave(); });
	click('waiting_leave', function(){ game.leave(); });
	click('invite', function(){ game.showInvite($('room').hidden); });
	click('room_close', function(){ game.showInvite(false); });
	click('copy', function(){
		$('room_link').select();
		var done = function(){
			game.showInvite(false);
			game.say('Copied. Send it to your friends. The Invite button shows the link again.');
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

	$('soldiers').addEventListener('input', function(){
		game.touched_soldiers = performance.now();
		$('soldiers_text').textContent = this.value + '%';
		game.command({type: 'soldiers', percent: this.value});
	});
	this.bindTriangle();

	var small = $('small_map');
	function jump(event){
		var box = small.getBoundingClientRect();
		var x = Math.floor((event.clientX - box.left) / box.width * Sim.W), y = Math.floor((event.clientY - box.top) / box.height * Sim.H * 2);
		var tile = Math.max(0, Math.min(Sim.H * 2 - 1, y)) * Sim.W + Math.max(0, Math.min(Sim.W - 1, x));
		view.follow = false;
		view.look(view.placeOf(tile), tile);
	}
	small.addEventListener('pointerdown', function(event){
		if(small.setPointerCapture) try { small.setPointerCapture(event.pointerId); } catch(e){}
		jump(event);
	});
	small.addEventListener('pointermove', function(event){ if(event.buttons) jump(event); });

	$('name').value = remember('name') || 'Ant ' + (10 + Math.floor(Math.random() * 90));
	$('level').value = remember('level') || '2';
	if(typeof Peer === 'undefined')
		$('quick').disabled = $('friends').disabled = $('join').disabled = true;
};

/*
 * The behavior control: a triangle with a job in every corner. The closer the
 * knob is to a corner, the more ants do that job.
 */

var CORNERS = [
	{job: 'forage', x: 60, y: 16},
	{job: 'dig', x: 14, y: 82},
	{job: 'nurse', x: 106, y: 82}
];

GameController.prototype.bindTriangle = function(){
	var game = this, canvas = $('behavior');
	function set(event){
		var box = canvas.getBoundingClientRect(), a = CORNERS[0], b = CORNERS[1], c = CORNERS[2];
		var x = (event.clientX - box.left) * canvas.width / box.width, y = (event.clientY - box.top) * canvas.height / box.height;
		var area = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
		var f = Math.max(0, ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / area);
		var d = Math.max(0, ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / area);
		var n = Math.max(0, 1 - ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / area - ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / area);
		game.setBehavior(f, d, n);
	}
	canvas.addEventListener('pointerdown', function(event){
		if(canvas.setPointerCapture) try { canvas.setPointerCapture(event.pointerId); } catch(e){}
		set(event);
	});
	canvas.addEventListener('pointermove', function(event){ if(event.buttons) set(event); });
	canvas.addEventListener('keydown', function(event){
		var b = game.behavior || {forage: 34, dig: 33, nurse: 33}, step = 8, f = b.forage, d = b.dig, n = b.nurse;
		if(event.key === 'ArrowUp') f += step;
		else if(event.key === 'ArrowDown') f = Math.max(0, f - step);
		else if(event.key === 'ArrowLeft') d += step;
		else if(event.key === 'ArrowRight') n += step;
		else return;
		event.preventDefault();
		event.stopPropagation();
		game.setBehavior(f, d, n);
	});
};

GameController.prototype.setBehavior = function(f, d, n){
	var sum = f + d + n;
	this.behavior = {forage: 100 * f / sum, dig: 100 * d / sum, nurse: 100 * n / sum};
	this.touched_behavior = performance.now();
	this.command({type: 'behavior', forage: this.behavior.forage, dig: this.behavior.dig, nurse: this.behavior.nurse});
	this.drawTriangle();
};

GameController.prototype.drawTriangle = function(){
	var canvas = $('behavior'), c = canvas.getContext('2d'), b = this.behavior;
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
	c.textAlign = 'center';
	c.fillText('Forage ' + Math.round(b.forage) + '%', 60, 10);
	c.textAlign = 'left';
	c.fillText('Dig ' + Math.round(b.dig) + '%', 2, 96);
	c.textAlign = 'right';
	c.fillText('Nurse ' + Math.round(b.nurse) + '%', 119, 96);
	var x = 0, y = 0;
	CORNERS.forEach(function(corner){
		x += corner.x * b[corner.job] / 100;
		y += corner.y * b[corner.job] / 100;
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

	//teammates share these controls, so they can change by themselves
	if(!this.touched_behavior || now - this.touched_behavior > 1500 || !this.behavior){
		this.behavior = snapshot.behavior;
		this.drawTriangle();
	}
	if(!this.touched_soldiers || now - this.touched_soldiers > 1500){
		$('soldiers').value = snapshot.soldiers;
		$('soldiers_text').textContent = Math.round(snapshot.soldiers) + '%';
	}

	var you = snapshot.you, side = snapshot.side;
	function bar(id, value){
		$(id).firstElementChild.style.height = Math.max(0, Math.min(100, value)) + '%';
		$(id).title = Math.round(value) + '%';
	}
	bar('health_you', you ? Math.min(you.energy, you.hp) : 0);
	bar('health_black', snapshot.colonies[0].health);
	bar('health_red', snapshot.colonies[1].health);
	snapshot.colonies.forEach(function(colony, s){
		$('workers' + s).textContent = colony.workers;
		$('fighters' + s).textContent = colony.soldiers;
		$('brood' + s).textContent = colony.brood;
		$('food' + s).textContent = colony.food;
		$('queen' + s).textContent = colony.queen + '%';
		$('side' + s).classList.toggle('mine', s === side && !this.is_demo);
	}, this);
	$('you_text').textContent = !you ? 'Waiting for a new yellow ant...' :
		(you.hp < 100 ? 'Health ' + you.hp + '%. ' : '') +
		(you.energy < 50 ? words('You are hungry: double-click on food to eat. ') : '') +
		(you.food ? 'Carrying food. ' : '') +
		(you.followers ? you.followers + ' following. ' : '') + (you.raiders ? you.raiders + ' attacking. ' : '');
	$('attack').disabled = !you || !you.followers;
	$('release').disabled = !you || !(you.followers || you.raiders);
};
