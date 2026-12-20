// Vercel entry point. The app is a plain Node http server, so the function hands each
// request straight to it; the server prepares the database on the first request.
'use strict';
const server = require('../src/server');

module.exports = (req, res) => server.emit('request', req, res);
