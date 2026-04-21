const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");

class CampaignStore {
  constructor(baseDir) {
    this.baseDir = baseDir;
    this.filePath = path.join(baseDir, "campaigns.json");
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

    const items = this.readAll();
    items.push(campaign);
    this.writeAll(items);
    return campaign;
  }

  get(id) {
    const campaign = this.readAll().find((item) => item.id === id);
    return campaign || null;
  }

  updateRecipient(id, email, patch) {
    return this.updateManyRecipients(id, [email], patch);
  }

  updateCampaign(id, patch) {
    const items = this.readAll();
    const index = items.findIndex((item) => item.id === id);
    if (index < 0) {
      return null;
    }

    const updated = {
      ...items[index],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    items[index] = updated;
    this.writeAll(items);
    return updated;
  }

  updateManyRecipients(id, emails, patch) {
    const items = this.readAll();
    const index = items.findIndex((item) => item.id === id);
    if (index < 0) {
      return null;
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
      return items[index];
    }

    const updatedCampaign = {
      ...items[index],
      recipients: updatedRecipients,
      updatedAt: new Date().toISOString(),
    };
    items[index] = updatedCampaign;
    this.writeAll(items);
    return updatedCampaign;
  }
}

module.exports = { CampaignStore };
