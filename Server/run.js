/*
 * Shows the game on this computer while working on it: node run.js
 *
 * The game itself needs no server program. Any web space that can hold files
 * will do, such as GitHub Pages.
 */
var http = require('http');
var fs = require('fs');
var path = require('path');

var port = process.env.PORT || 8088;
var host = process.env.HOST || '127.0.0.1';	//HOST=0.0.0.0 lets others in your network in

var types = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.png': 'image/png',
	'.ico': 'image/x-icon',
	'.ogg': 'audio/ogg',
	'.mp3': 'audio/mpeg'
};

http.createServer(function(request, response){
	function refuse(status){
		response.writeHead(status, {'Content-Type': 'text/plain'});
		response.end(http.STATUS_CODES[status]);
	}
	var file;
	try {
		file = path.join(__dirname, decodeURIComponent(request.url.split('?')[0]));
	} catch(e){
		return refuse(400);
	}
	if(file === __dirname + path.sep) file += 'index.html';
	//only files of known types, and only from this folder
	if(file.indexOf(__dirname + path.sep) !== 0 || !types[path.extname(file)])
		return refuse(404);
	fs.readFile(file, function(error, content){
		if(error) return refuse(404);
		response.writeHead(200, {'Content-Type': types[path.extname(file)], 'Cache-Control': 'no-cache'});
		response.end(content);
	});
}).listen(port, host, function(){
	console.log('OpenAnt is at http://' + (host === '0.0.0.0' ? 'localhost' : host) + ':' + port + '/');
});
