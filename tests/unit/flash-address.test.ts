import { expect, test } from "bun:test";

import { flash } from "@/lib/flash";

test("the message goes in the query and the #part of the page stays last", () => {
  expect(flash("/platform/settings?files=1#files", "Done")).toBe("/platform/settings?files=1&saved=Done#files");
  expect(flash("/clients", "Added")).toBe("/clients?saved=Added");
});
