/*
 * This file is part of Open Ant, under the GNU General Public License,
 * version 3 or later.
 *
 * Starts the game, on a web page or in the desktop app (see the folder Desktop).
 * And what is different in that app: updates, links from friends, for which it
 * has no address bar, and the full screen.
 */
(function(){

var APP = window.OpenAntApp || null, seen = '';

window.addEventListener('load', function(){
	OpenAnt = new Prime();
	OpenAnt.run();
});

function show(id, on){ $(id).hidden = !on; }

function day(game){
	return new Date(game.date * 1000).toLocaleDateString(undefined, {day: 'numeric', month: 'long', year: 'numeric'});
}

//where links to a room lead: from the app to the website, where everybody can play
GameController.prototype.address = function(){
	return APP ? APP.site : window.location.href.split('#')[0];
};

//The menu is there: the app now knows that this version works.
GameController.prototype.bindApp = function(){
	if(!APP) return;
	var game = this;

	function follow(state){
		if(!state) return;
		var ready = state.status === 'ready' && !!state.next;
		$('app_text').textContent = {
			checking: 'Looking for a new version...',
			newest: 'You have the newest version.',
			failed: 'Could not check. Are you online?'
		}[state.status] || (ready ? 'A new version is ready.' : '');
		$('app_version').textContent = 'Game of ' + day(state.game) + ', app ' + state.version;
		$('app_version').title = 'Version ' + state.game.name;
		$('app_check').disabled = state.status === 'checking';
		$('app_auto').checked = state.automatic;
		show('app_new', state.newer_app);
		//a game that goes on is never interrupted: it is said once, and offered in the menu
		if(!ready) show('update', false);
		else if(seen !== state.next.name){
			seen = state.next.name;
			show('update', true);
			if($('menu').hidden) game.say('A new version of the game is ready. You find it in the menu.');
		}
	}

	show('app', true);
	show('friend_row', true);
	$('app_check').addEventListener('click', function(){
		seen = '';		//who asks wants to see it, also after "Later"
		APP.check();
	});
	$('app_auto').addEventListener('change', function(){ APP.automatic($('app_auto').checked); });
	$('app_full').addEventListener('click', APP.fullScreen);
	$('app_get').addEventListener('click', APP.getApp);
	$('update_now').addEventListener('click', function(){
		game.keep();
		APP.restart();
	});
	$('update_later').addEventListener('click', function(){ show('update', false); });

	function join(){
		var text = $('friend_link').value.trim(), room = game.roomName(text.split('#').pop());
		$('menu_error').textContent = room ? '' : 'That is not a link to a game. It looks like ' + APP.site + '#r-ab12cde';
		if(!room) return;
		$('friend_link').value = '';
		game.startOnline(room, true);
	}
	$('friend_join').addEventListener('click', join);
	$('friend_link').addEventListener('keydown', function(event){ if(event.key === 'Enter') join(); });

	APP.changed(follow);
	APP.state().then(follow);
	APP.started();
};

})();
