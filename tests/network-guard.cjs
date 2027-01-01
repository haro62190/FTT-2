// Unit and integration tests must never contact real Discord, Twitch or other services.
// Local mock HTTP/WebSocket servers remain available without any real credentials.
const net = require('node:net');
const allowed = (host) => ['localhost', '127.0.0.1', '::1', '[::1]'].includes(String(host ?? 'localhost').toLowerCase());
const blocked = () => { throw new Error('Tests: connexion externe interdite'); };
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const opts = typeof first === 'number' ? { port: first, host: typeof args[1] === 'string' ? args[1] : 'localhost' } : first;
  if (!opts || typeof opts !== 'object' || opts.path || !allowed(opts.host ?? opts.hostname)) blocked();
  return connect.apply(this, args);
};
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  if (typeof args[0] === 'number') {
    if (typeof args[1] === 'string') {
      if (!allowed(args[1])) blocked();
    } else args.splice(1, 0, '127.0.0.1');
  } else if (args[0] && typeof args[0] === 'object' && !args[0].path && allowed(args[0].host)) {
    args[0] = { ...args[0], host: args[0].host ?? '127.0.0.1' };
  } else blocked();
  return listen.apply(this, args);
};
const fetchOriginal = globalThis.fetch;
globalThis.fetch = function (input, ...args) {
  const target = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (!allowed(target.hostname)) blocked();
  return fetchOriginal.call(this, input, ...args);
};
