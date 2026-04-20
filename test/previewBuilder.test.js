const { buildPreviewPayload } = require("../src/services/previewBuilder");

describe("previewBuilder", () => {
  it("builds preview with dedupe stats", () => {
    const preview = buildPreviewPayload({
      recipientsText: "a@example.com\na@example.com\nb@example.com",
      csvBuffer: null,
      subject: "Notice",
      body: "Content",
      uploadedAttachments: [],
      selectedLibraryAttachments: [],
    });

    expect(preview.recipients.length).toBe(2);
    expect(preview.stats.duplicateCount).toBe(1);
  });

  it("throws when attachment count exceeds 3", () => {
    expect(() =>
      buildPreviewPayload({
        recipientsText: "a@example.com",
        csvBuffer: null,
        subject: "Notice",
        body: "Content",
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
        uploadedAttachments: [],
        selectedLibraryAttachments: [],
      })
    ).toThrow(/email 컬럼/);
  });
});
