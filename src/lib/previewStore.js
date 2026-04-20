const { v4: uuidv4 } = require("uuid");

class PreviewStore {
  constructor() {
    this.map = new Map();
  }

  save(payload) {
    const id = uuidv4();
    this.map.set(id, payload);
    return id;
  }

  get(id) {
    return this.map.get(id);
  }

  consume(id) {
    const payload = this.map.get(id);
    if (!payload) {
      return null;
    }
    this.map.delete(id);
    return payload;
  }

  delete(id) {
    this.map.delete(id);
  }
}

module.exports = { PreviewStore };
