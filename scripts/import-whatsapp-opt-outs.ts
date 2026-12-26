/**
 * Brings a list of WhatsApp opt-outs into the business's own list, so none of
 * those numbers gets an automatic message or an offer. The file has one number
 * a line; anything after a comma on the line is ignored.
 *
 *   bun scripts/import-whatsapp-opt-outs.ts --org=ID --file=opt-outs.txt          # counts only
 *   bun scripts/import-whatsapp-opt-outs.ts --org=ID --file=opt-outs.txt --save
 */
import { readFileSync } from "node:fs";

import { importOptOuts } from "@/lib/notifications/whatsapp-opt-out";
import { prisma } from "@/lib/prisma";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

async function main() {
  const orgId = arg("org");
  const file = arg("file");
  if (!orgId || !file) throw new Error("Give --org=ID and --file=PATH");
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } });
  if (!org) throw new Error("No such business");
  const phones = readFileSync(file, "utf8").split(/\r?\n/).map((line) => line.split(",")[0].trim()).filter((v) => /\d/.test(v));
  console.log(`${phones.length} numbers in the file, for ${org.name}.`);
  if (!process.argv.includes("--save")) return console.log("Nothing saved. Add --save to bring them in.");
  const { added, known, unreadable } = await importOptOuts(orgId, phones, "Imported list");
  console.log(`Added ${added}, already there ${known}, not a number ${unreadable}.`);
}

main()
  .catch((err) => { console.error(err instanceof Error ? err.message : err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
