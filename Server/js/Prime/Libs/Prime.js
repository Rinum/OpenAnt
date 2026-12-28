/*
 * Prime Class
 */
Prime = function(data){
	this.data = data || {};
	this.init();
};

Prime.prototype.init = function(){
	this.viewport = document.getElementById('viewport');
	
	//Initialize objects container
	this.object_id = 0;
	this.objects = {};
	
	//Initialize controllers container
	this.controller_id = 0;
	this.controllers = {};
	
	//Load initial controllers & objects
	this.load();
	
	//Initialize logic
	this.logic = new Prime.Logic(this);
	
	//Initialize frame
	this.frame = new Prime.Frame(this);
};

//The game puts its own controllers in here, see openant.js
Prime.prototype.load = function(){
};

Prime.prototype.run = function(){
	//Initialize gameloop
	this.gameloop = function(){
		this.logic.run();
		this.frame.render();
		
		requestAnimationFrame(this.gameloop);
	}.bind(this);
	
	requestAnimationFrame(this.gameloop);
};

Prime.prototype.add_controller = function(controller){
	var id = this.controller_id++;
	this.controllers[id] = controller;
	
	return id;
};

Prime.prototype.add_object = function(object){
	var id = this.object_id++;
	this.objects[id] = object;
	
	return id;
};

/*
 * Logic Class
 * Solely responsible for running logic functions attached to objects and players
 */
Prime.Logic = function(parent){
	this.parent = parent;
};

Prime.Logic.prototype.run = function(){
	//Controller logic
	var controllers = this.parent.controllers;
	for(var j in controllers){
		if(controllers[j].run){
			controllers[j].run();
		}
	}
};

/*
 * Frame Class
 * Solely responsible for drawing objects on the canvas
 */

Prime.Frame = function(parent){
	this.parent = parent;
};

Prime.Frame.prototype.render = function(){
	//render all objects
	var objects = this.parent.objects;
	for(var i in objects){
		if(objects[i].render){
			objects[i].render();
		}
	}
};
