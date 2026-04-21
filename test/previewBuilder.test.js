const { buildPreviewPayload } = require("../src/services/previewBuilder");
const { getNextRunAt } = require("../src/lib/gmailBatchPolicy");

describe("previewBuilder", () => {
  it("builds preview with dedupe stats", () => {
    const preview = buildPreviewPayload({
      recipientsText: "a@example.com\na@example.com\nb@example.com",
      csvBuffer: null,
      subject: "Notice",
      body: "Content",
      sendMode: "immediate",
      uploadedAttachments: [],
      selectedLibraryAttachments: [],
    });

    expect(preview.recipients.length).toBe(2);
    expect(preview.stats.duplicateCount).toBe(1);
    expect(preview.sendMode).toBe("immediate");
    expect(preview.batch).toBeNull();
  });

  it("defaults unknown sendMode to immediate", () => {
    const preview = buildPreviewPayload({
      recipientsText: "a@example.com",
      csvBuffer: null,
      subject: "Notice",
      body: "Content",
      sendMode: "unknown",
      uploadedAttachments: [],
      selectedLibraryAttachments: [],
    });

    expect(preview.sendMode).toBe("immediate");
    expect(preview.batch).toBeNull();
  });

  it("includes auto-batch metadata when sendMode is auto-batch", () => {
    const fixedNow = new Date("2026-04-20T08:30:00.000Z");
    vi.useFakeTimers();
    try {
      vi.setSystemTime(fixedNow);

      const preview = buildPreviewPayload({
        recipientsText: "a@example.com\nb@example.com",
        csvBuffer: null,
        subject: "Notice",
        body: "Content",
        sendMode: "auto-batch",
        uploadedAttachments: [],
        selectedLibraryAttachments: [],
      });

      expect(preview.sendMode).toBe("auto-batch");
      expect(preview.batch).toEqual({
        todayPlannedCount: 2,
        remainingAfterToday: 0,
        nextRunAt: getNextRunAt(fixedNow).toISOString(),
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("throws when attachment count exceeds 3", () => {
    expect(() =>
      buildPreviewPayload({
        recipientsText: "a@example.com",
        csvBuffer: null,
        subject: "Notice",
        body: "Content",
        sendMode: "immediate",
        uploadedAttachments: [{}, {}],
        selectedLibraryAttachments: [{}, {}],
      })
    ).toThrow(/최대 3개/);
  });

  it("throws on missing csv email column", () => {
    expect(() =>
      buildPreviewPayload({
        recipientsText: "",
        csvBuffer: Buffer.from("name\nabc"),
        subject: "Notice",
        body: "Content",
        sendMode: "immediate",
        uploadedAttachments: [],
        selectedLibraryAttachments: [],
      })
    ).toThrow(/email 컬럼/);
  });
});
