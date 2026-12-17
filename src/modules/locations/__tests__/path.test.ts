import { describe, expect, it } from "vitest";
import { buildLocationPath } from "../service";

describe("buildLocationPath", () => {
  it("luôn có dấu / ở đầu và cuối cho node gốc", () => {
    expect(buildLocationPath(null, "campus-1")).toBe("/campus-1/");
  });

  it("nối đúng path cho node con", () => {
    expect(buildLocationPath("/campus-1/toa-f/", "tang-2")).toBe("/campus-1/toa-f/tang-2/");
  });
});
