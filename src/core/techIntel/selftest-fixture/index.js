const lib = require('./lib');
module.exports = function retry(n) { return lib.backoff(n) * 2; };
