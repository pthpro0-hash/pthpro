const { PreviewStore } = require("../src/lib/previewStore");

describe("previewStore", () => {
  it("consumes preview only once", () => {
    const store = new PreviewStore();
    const id = store.save({ hello: "world" });

    const first = store.consume(id);
    const second = store.consume(id);

    expect(first).toEqual({ hello: "world" });
    expect(second).toBeNull();
  });
});
