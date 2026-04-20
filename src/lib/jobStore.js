const { v4: uuidv4 } = require("uuid");

class JobStore {
  constructor() {
    this.jobs = new Map();
  }

  create(previewId, total) {
    const id = uuidv4();
    const job = {
      id,
      previewId,
      status: "pending",
      total,
      currentIndex: 0,
      successCount: 0,
      failureCount: 0,
      results: [],
      startedAt: new Date().toISOString(),
      endedAt: null,
    };
    this.jobs.set(id, job);
    return job;
  }

  get(id) {
    return this.jobs.get(id);
  }

  markSending(id) {
    const job = this.get(id);
    if (!job) return;
    job.status = "sending";
  }

  addResult(id, result) {
    const job = this.get(id);
    if (!job) return;
    job.currentIndex += 1;
    if (result.success) {
      job.successCount += 1;
    } else {
      job.failureCount += 1;
    }
    job.results.push(result);
  }

  complete(id) {
    const job = this.get(id);
    if (!job) return;
    job.status = "done";
    job.endedAt = new Date().toISOString();
  }

  fail(id, message) {
    const job = this.get(id);
    if (!job) return;
    job.status = "failed";
    job.error = message;
    job.endedAt = new Date().toISOString();
  }
}

module.exports = { JobStore };
