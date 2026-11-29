import { describe, expect, it } from "bun:test";

import { formatPaymentAccounts, parsePaymentAccounts } from "@/lib/branding-accounts";

describe("bank accounts on documents", () => {
  it("prints the SWIFT code under the account when there is one", () => {
    const block = formatPaymentAccounts([
      { bankName: "ABSA Bank Uganda", branch: "Kampala Road", accountName: "Example Ltd", accountNumber: "123", swiftCode: "barcugkx" },
      { bankName: "DFCU Bank", branch: "Bugolobi", accountName: "Example Ltd", accountNumber: "456" },
    ]);
    expect(block).toBe(
      "ABSA Bank Uganda\nBranch: Kampala Road\nA/c Name: Example Ltd\nA/c No.: 123\nSWIFT: BARCUGKX\n\n" +
        "DFCU Bank\nBranch: Bugolobi\nA/c Name: Example Ltd\nA/c No.: 456",
    );
  });

  it("reads accounts saved before the SWIFT field existed", () => {
    const [account] = parsePaymentAccounts(JSON.stringify([{ bankName: "DFCU Bank", branch: "", accountName: "", accountNumber: "456" }]));
    expect(account.swiftCode).toBe("");
    expect(formatPaymentAccounts([account])).toBe("DFCU Bank\nA/c No.: 456");
  });
});
