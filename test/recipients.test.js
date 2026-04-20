const {
  parseRecipientsText,
  parseRecipientsCsvBuffer,
  buildRecipientSet,
} = require("../src/lib/recipients");

describe("recipients", () => {
  it("deduplicates and excludes invalid emails", () => {
    const textRows = parseRecipientsText(
      "A@example.com\ninvalid\nb@example.com\na@example.com"
    );
    const result = buildRecipientSet({
      textRecipients: textRows,
      csvRecipients: [],
    });

    expect(result.recipients).toEqual([
      { email: "a@example.com", name: "" },
      { email: "b@example.com", name: "" },
    ]);
    expect(result.duplicateCount).toBe(1);
    expect(result.invalidCount).toBe(1);
  });

  it("parses csv with case-insensitive headers", () => {
    const csv = Buffer.from("Name,Email\nKim,kim@example.com\nLee,lee@example.com");
    const parsed = parseRecipientsCsvBuffer(csv);
    expect(parsed.missingEmailHeader).toBe(false);
    expect(parsed.rows).toEqual([
      { name: "Kim", email: "kim@example.com" },
      { name: "Lee", email: "lee@example.com" },
    ]);
  });

  it("returns missing header when email column is absent", () => {
    const csv = Buffer.from("username\nkim");
    const parsed = parseRecipientsCsvBuffer(csv);
    expect(parsed.missingEmailHeader).toBe(true);
  });
});
