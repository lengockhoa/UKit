exports.backoff = function (n) { return Math.min(1000, 2 ** n * 100); };
