const moduleStore = new Map();

export function save(key, value) {
  moduleStore.set(key, value);
  return value;
}

export function load(key) {
  return moduleStore.get(key);
}

function createMemoryStore() {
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

export function createStore(backend) {
  if (backend === 'memory') return createMemoryStore();
  throw new Error(`backend not implemented: ${backend}`);
}
