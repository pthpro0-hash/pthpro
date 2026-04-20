const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");
const { sanitizeFilename } = require("./attachments");

class AttachmentLibrary {
  constructor(baseDir) {
    this.baseDir = baseDir;
    this.filesDir = path.join(baseDir, "attachments");
    this.indexPath = path.join(baseDir, "attachment-library.json");
    this.ensureStorage();
  }

  ensureStorage() {
    fs.mkdirSync(this.filesDir, { recursive: true });
    if (!fs.existsSync(this.indexPath)) {
      fs.writeFileSync(this.indexPath, "[]", "utf8");
    }
  }

  readIndex() {
    try {
      const raw = fs.readFileSync(this.indexPath, "utf8");
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_e) {
      return [];
    }
  }

  writeIndex(items) {
    fs.writeFileSync(this.indexPath, JSON.stringify(items, null, 2), "utf8");
  }

  list() {
    return this.readIndex().sort((a, b) =>
      a.uploadedAt > b.uploadedAt ? -1 : 1
    );
  }

  addUploadedFile(file) {
    const date = new Date().toISOString().slice(0, 10);
    const dir = path.join(this.filesDir, date);
    fs.mkdirSync(dir, { recursive: true });

    const id = uuidv4();
    const safe = sanitizeFilename(file.originalname || file.filename);
    const storedName = `${id}-${safe}`;
    const storedPath = path.join(dir, storedName);
    fs.renameSync(file.path, storedPath);

    const item = {
      id,
      originalName: file.originalname || safe,
      storedName,
      storedPath,
      mimeType: file.mimetype || "application/octet-stream",
      size: Number(file.size || 0),
      uploadedAt: new Date().toISOString(),
    };

    const index = this.readIndex();
    index.push(item);
    this.writeIndex(index);
    return item;
  }

  getByIds(ids) {
    const set = new Set(ids || []);
    return this.list().filter((item) => set.has(item.id));
  }
}

module.exports = { AttachmentLibrary };
