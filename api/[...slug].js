// Vercel entry point. Every /api/* path lands here and is handed to the same Node
// server the app runs locally, so the routes are identical in both places.
'use strict';
const server = require('../src/server');

module.exports = (req, res) => server.emit('request', req, res);
