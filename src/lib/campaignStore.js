const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");

class CampaignStore {
  constructor(baseDir) {
    this.baseDir = baseDir;
    this.filePath = path.join(baseDir, "campaigns.json");
    this.lockFilePath = path.join(baseDir, "campaigns.json.lock");
  }

  readAll() {
    if (!fs.existsSync(this.filePath)) {
      return [];
    }

    const raw = fs.readFileSync(this.filePath, "utf-8");
    if (!raw.trim()) {
      return [];
    }

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error("Invalid campaigns.json: root value must be a JSON array.");
    }
    return parsed;
  }

  writeAll(items) {
    fs.mkdirSync(this.baseDir, { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(items, null, 2));
  }

  withWriteLock(work) {
    fs.mkdirSync(this.baseDir, { recursive: true });

    let lockFd = null;
    let attempts = 0;
    while (lockFd === null) {
      try {
        lockFd = fs.openSync(this.lockFilePath, "wx");
      } catch (error) {
        if (error?.code !== "EEXIST") {
          throw error;
        }
        attempts += 1;
        if (attempts >= 10000) {
          throw new Error("Timed out while acquiring campaigns store write lock.");
        }
      }
    }

    try {
      return work();
    } finally {
      fs.closeSync(lockFd);
      fs.rmSync(this.lockFilePath, { force: true });
    }
  }

  updateAtomically(mutator) {
    return this.withWriteLock(() => {
      const items = this.readAll();
      const result = mutator(items);
      if (!result || result.shouldWrite !== true) {
        return result ? result.value : null;
      }
      this.writeAll(items);
      return result.value;
    });
  }

  create({ subject, body, sendMode, todayPlannedCount, nextRunAt, recipients, status }) {
    const now = new Date().toISOString();
    const initialStatus =
      status || (sendMode === "auto-batch" ? "scheduled" : "queued");
    const campaign = {
      id: uuidv4(),
      status: initialStatus,
      subject,
      body,
      sendMode,
      todayPlannedCount,
      nextRunAt,
      recipients: (recipients || []).map((recipient) => ({
        email: recipient.email,
        status: "queued",
        sentAt: null,
        error: "",
      })),
      createdAt: now,
      updatedAt: now,
    };

    return this.updateAtomically((items) => {
      items.push(campaign);
      return {
        value: campaign,
        shouldWrite: true,
      };
    });
  }

  get(id) {
    const campaign = this.readAll().find((item) => item.id === id);
    return campaign || null;
  }

  updateRecipient(id, email, patch) {
    return this.updateManyRecipients(id, [email], patch);
  }

  updateCampaign(id, patch) {
    return this.updateAtomically((items) => {
      const index = items.findIndex((item) => item.id === id);
      if (index < 0) {
        return { value: null, shouldWrite: false };
      }

      const updated = {
        ...items[index],
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      items[index] = updated;
      return {
        value: updated,
        shouldWrite: true,
      };
    });
  }

  updateManyRecipients(id, emails, patch) {
    return this.updateAtomically((items) => {
      const index = items.findIndex((item) => item.id === id);
      if (index < 0) {
        return { value: null, shouldWrite: false };
      }

      const targetEmails = new Set((emails || []).map((email) => String(email).toLowerCase()));
      let matchedCount = 0;
      const updatedRecipients = (items[index].recipients || []).map((recipient) => {
        const recipientEmail = String(recipient.email || "").toLowerCase();
        if (!targetEmails.has(recipientEmail)) {
          return recipient;
        }
        matchedCount += 1;
        return { ...recipient, ...patch };
      });

      if (matchedCount === 0) {
        return {
          value: items[index],
          shouldWrite: false,
        };
      }

      const updatedCampaign = {
        ...items[index],
        recipients: updatedRecipients,
        updatedAt: new Date().toISOString(),
      };
      items[index] = updatedCampaign;
      return {
        value: updatedCampaign,
        shouldWrite: true,
      };
    });
  }
}

module.exports = { CampaignStore };
