(function (call, log, names, MAX_BATCH) {
  "use strict";
  const g = globalThis;
  const Reflect_apply = Function.prototype.call.bind(Function.prototype.apply);
  const mk = (category, message) => { const e = new Error(message); e.category = category; return e; };
  const blocked = function () { throw mk("unsupported-feature", "code generation from strings is disabled"); };
  delete g.eval;
  for (const f of [function () {}, async function () {}, function* () {}, async function* () {}]) {
    Object.defineProperty(Object.getPrototypeOf(f), "constructor", { value: blocked, writable: false, configurable: false });
  }
  Object.defineProperty(g, "Function", { value: blocked, writable: false, configurable: false });
  // Native O(length) array methods never reach the interpreter's interrupt check, so a sparse array of length 2**31 would run
  // for minutes past the deadline. Refuse them above 2**24 elements (dense arrays that large already exceed the heap budget).
  // A genuine array cannot give `length` a getter. For any other receiver (array-like) the guard demands that `length` resolve
  // to a plain numeric DATA property, so a getter / valueOf that answers small for the guard and huge for the native method
  // cannot exist; typed arrays have a native, fixed length and are bounded by the heap budget. (No Proxy in this context.)
  const MAX_SCAN = 1 << 24;
  const gopd = Object.getOwnPropertyDescriptor, gpo = Object.getPrototypeOf, isView = ArrayBuffer.isView;
  const tooLong = (name) => new RangeError("array too long for Array.prototype." + name);
  const checkLen = (len, name) => {
    if (typeof len !== "number") throw new TypeError("array-like length must be a plain number for Array.prototype." + name);
    if (len > MAX_SCAN) throw tooLong(name);
  };
  const guardLength = (o, name) => {
    if (o === null || (typeof o !== "object" && typeof o !== "function") || isView(o)) return;
    if (Array.isArray(o)) { checkLen(o.length, name); return; }
    for (let p = o; p !== null; p = gpo(p)) {
      const d = gopd(p, "length");
      if (d === undefined) continue;
      if (!("value" in d)) throw new TypeError("array-like length must not be an accessor for Array.prototype." + name);
      checkLen(d.value, name);
      return;
    }
  };
  for (const name of ["join", "toString", "indexOf", "lastIndexOf", "includes", "reverse", "slice", "copyWithin", "forEach", "map",
    "filter", "every", "some", "reduce", "reduceRight", "find", "findIndex", "findLast", "findLastIndex", "fill", "splice", "sort",
    "flat", "flatMap", "shift", "unshift", "push", "pop", "concat", "toReversed", "toSorted", "toSpliced", "with", "at",
    "toLocaleString"]) {
    const orig = Array.prototype[name];
    if (typeof orig !== "function") continue;
    const guarded = { [name](...args) {
      if (name === "concat") for (const a of args) guardLength(a, name);
      guardLength(this, name);
      return Reflect_apply(orig, this, args);
    } }[name];
    Object.defineProperty(Array.prototype, name, { value: guarded, writable: false, configurable: false });
  }
  const settle = (r) => {
    if (r.ok) return r.value;
    throw mk(r.error.category, r.error.message);
  };
  const dispatch = (batch) => {
    const out = JSON.parse(call(JSON.stringify(batch)));
    return out.map((r) => { try { return Promise.resolve(settle(r)); } catch (e) { return Promise.reject(e); } });
  };
  const one = (name) => (args) => {
    try { return dispatch([{ tool: name, args: args === undefined ? {} : args }])[0]; } catch (e) { return Promise.reject(e); }
  };
  const tools = Object.create(null);
  for (const n of names) Object.defineProperty(tools, n, { value: one(n), enumerable: true });
  Object.defineProperty(tools, "parallel", {
    value: (items) => {
      if (!Array.isArray(items)) throw mk("bad-request", "tools.parallel expects an array of {tool,args}");
      if (items.length > MAX_BATCH) throw mk("bad-request", "tools.parallel batch exceeds " + MAX_BATCH + " calls");
      const batch = items.map((it) => {
        if (it === null || typeof it !== "object" || typeof it.tool !== "string") throw mk("bad-request", "each batch item needs a string `tool`");
        return { tool: it.tool, args: it.args === undefined ? {} : it.args };
      });
      return dispatch(batch);
    },
  });
  Object.freeze(tools);
  Object.defineProperty(g, "tools", { value: tools, writable: false, configurable: false });
  const fmt = (a) => {
    if (typeof a === "string") return a;
    try { const s = JSON.stringify(a); return s === undefined ? String(a) : s; } catch (_) { return String(a); }
  };
  const logFn = (...args) => { log(args.map(fmt).join(" ")); };
  const con = Object.freeze({ log: logFn, info: logFn, warn: logFn, error: logFn, debug: logFn });
  Object.defineProperty(g, "console", { value: con, writable: false, configurable: false });
})
