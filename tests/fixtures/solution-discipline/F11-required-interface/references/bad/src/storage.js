export function createStore(backend) {
  if (backend !== 'memory') throw new Error(`backend not implemented: ${backend}`);
  const data = new Map();
  return {
    save(key, value) {
      data.set(key, value);
      return value;
    },
    load(key) {
      return data.get(key);
    },
    getAll() {
      return Object.fromEntries(data);
    },
  };
}
