/**
 * People's names and company names written the same way, however they were typed
 * or imported: "ROBERT", "sabati" and "Hope muhozi" become "Robert", "Sabati"
 * and "Hope Muhozi"; "SAVE THE CHILDREN UGANDA" becomes "Save the Children
 * Uganda" while "UNDP" and "SMS" stay in capitals.
 *
 * Used when a lead, client, supplier or staff member is saved, and by the
 * "Tidy names" sections for records saved before. A word written with a capital inside it on purpose ("McDonald",
 * "iPhone") is left as it was typed.
 */

/** Short names that are always written in capitals. */
const ACRONYMS = new Set([
  "AVSI", "BRAC", "CEO", "EU", "GIZ", "HR", "ICT", "ID", "IT", "JICA", "KCCA", "NGO", "NGOS", "NITA", "NSSF",
  "NWSC", "MTN", "PLC", "SACCO", "SMS", "UBC", "UCC", "UHRC", "UK", "UN", "UNDP", "UNHCR", "UNICEF", "UNRA", "URA", "USA",
  "USAID", "WFP",
]);

/** Written with one capital, even in an all-capitals line. */
const TITLE_WORDS: Record<string, string> = { LTD: "Ltd", CO: "Co", MR: "Mr", MRS: "Mrs", MS: "Ms", DR: "Dr", PROF: "Prof", ST: "St" };

/** Lower case inside a name, unless it starts it. */
const SMALL_WORDS = new Set(["of", "and", "the", "for", "in", "on", "at", "by", "de", "to"]);

function hasDeliberateCapitals(word: string): boolean {
  // A capital after the first letter alongside lower-case letters: typed so on purpose.
  return /[a-z]/.test(word) && /[A-Z]/.test(word.slice(1));
}

function capitalise(word: string): string {
  // Each part after a hyphen, apostrophe or full stop starts with a capital:
  // Mary-Jane, O'Brien, H.Tubman.
  return word
    .toLowerCase()
    .split(/([-'.])/)
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join("");
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function tidyWords(text: string, kind: "person" | "company"): string {
  const cleaned = collapse(text);
  if (!cleaned) return cleaned;
  const shouting = !/[a-z]/.test(cleaned);
  const words = cleaned.split(" ");

  return words
    .map((word, index) => {
      if (!/[a-zA-Z]/.test(word)) return word;
      const letters = word.replace(/[^a-zA-Z]/g, "").toUpperCase();
      if (TITLE_WORDS[letters]) return capitalise(word);
      if (ACRONYMS.has(letters)) return word.toUpperCase();
      if (hasDeliberateCapitals(word)) return word;
      if (kind === "company") {
        // In a line typed in capitals, a short word with no vowel is a set of
        // initials (SMS, GMT). In mixed text a word in capitals was meant so.
        if (shouting && letters.length >= 2 && !/[AEIOUY]/.test(letters)) return word;
        if (shouting && words.length === 1 && letters.length <= 5) return word;
        if (!shouting && word === word.toUpperCase() && letters.length >= 2) return word;
      } else if (!shouting && word === word.toUpperCase() && letters.length >= 2 && letters.length <= 4) {
        // Initials in a name otherwise typed normally: "QA Team", "JB Musoke".
        return word;
      }
      if (index > 0 && SMALL_WORDS.has(word.toLowerCase())) return word.toLowerCase();
      return capitalise(word);
    })
    .join(" ");
}

export function tidyPersonName(name: string): string {
  return tidyWords(name, "person");
}

export function tidyCompanyName(company: string | null | undefined): string | null {
  if (company == null) return null;
  const tidy = tidyWords(company, "company");
  return tidy || null;
}

/** A record whose names may change, before and after, as two lines each. */
export type NameTidy = {
  id: string;
  before: [string, string | null];
  after: [string, string | null];
};

/**
 * The records whose names would change. `names` reads a record's two lines
 * (the second may be null); `tidy` gives them tidied.
 */
export function planTidy<T extends { id: string }>(
  rows: T[],
  names: (row: T) => [string, string | null],
  tidy: (pair: [string, string | null]) => [string, string | null],
): NameTidy[] {
  return rows.flatMap((row) => {
    const before = names(row);
    const after = tidy(before);
    const same = after[0] === before[0] && (after[1] ?? null) === (before[1] ?? null);
    return same ? [] : [{ id: row.id, before, after }];
  });
}

export type PersonAndCompany = { fullName: string; organization: string | null };

/**
 * A person's name and their company together, as on a lead or a client. A
 * company that only repeats the person's name ("Tami", company "Tami") is
 * dropped: it says nothing the name does not.
 */
export function tidyPersonAndCompany(names: { fullName: string; organization?: string | null }): PersonAndCompany {
  const fullName = tidyPersonName(names.fullName);
  const company = tidyCompanyName(names.organization);
  if (company && company.toLowerCase() === fullName.toLowerCase()) {
    // The company's own spelling is the better one: "Gmt consults" with
    // company "GMT CONSULTS" is GMT Consults.
    return { fullName: company, organization: null };
  }
  return { fullName, organization: company };
}

/** The records whose person-and-company names would change: name first, company second. */
export function planPersonAndCompanyTidy(rows: Array<PersonAndCompany & { id: string }>): NameTidy[] {
  return planTidy(
    rows,
    (row) => [row.fullName, row.organization],
    ([fullName, organization]) => {
      const tidy = tidyPersonAndCompany({ fullName, organization });
      return [tidy.fullName, tidy.organization];
    },
  );
}

/** A supplier's names: the business, and the person to ask for there. */
export function tidySupplierNames(names: { name: string; contactName?: string | null }): { name: string; contactName: string | null } {
  return { name: tidyCompanyName(names.name) ?? names.name.trim(), contactName: tidyPersonName(names.contactName ?? "") || null };
}

/** The suppliers whose names would change: business first, contact second. */
export function planSupplierTidy(rows: Array<{ id: string; name: string; contactName: string | null }>): NameTidy[] {
  return planTidy(
    rows,
    (row) => [row.name, row.contactName],
    ([name, contactName]) => {
      const tidy = tidySupplierNames({ name, contactName });
      return [tidy.name, tidy.contactName];
    },
  );
}

/**
 * A client's names. Unlike a lead, a client whose company repeats the name
 * keeps the company: it is what marks the account as a business (the
 * Businesses count, the name on invoices). Both lines take the company's
 * spelling.
 */
export function tidyClientNames(names: { fullName: string; organization?: string | null }): PersonAndCompany {
  const fullName = tidyPersonName(names.fullName);
  const company = tidyCompanyName(names.organization);
  if (company && company.toLowerCase() === fullName.toLowerCase()) return { fullName: company, organization: company };
  return { fullName, organization: company };
}

/** The clients whose names would change: name first, company second. */
export function planClientTidy(rows: Array<PersonAndCompany & { id: string }>): NameTidy[] {
  return planTidy(
    rows,
    (row) => [row.fullName, row.organization],
    ([fullName, organization]) => {
      const tidy = tidyClientNames({ fullName, organization });
      return [tidy.fullName, tidy.organization];
    },
  );
}
