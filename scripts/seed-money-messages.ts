/**
 * Writes the messages about money (lib/notifications/money-messages) as one
 * business's own message templates.
 *
 * Switched off by default, and that is the important part. A message that is
 * on here but not yet approved by Meta fails every time, which is worse than
 * the plain text it replaces: that at least reaches a client who wrote today.
 * A row that is off is treated as absent. Switch each one on only once Meta
 * has approved it.
 *
 *   bun scripts/seed-money-messages.ts --org=ID                                # all, off
 *   bun scripts/seed-money-messages.ts --org=ID --activate=PAYMENT_RECEIVED    # one, after Meta approves it
 *   bun scripts/seed-money-messages.ts --org=ID --activate=all
 */
import { MONEY_MESSAGES, moneyMessageBlanks, moneyMessageBody } from "@/lib/notifications/money-messages";
import { prisma } from "@/lib/prisma";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

async function main() {
  const orgId = arg("org");
  if (!orgId) throw new Error("Give --org=ID");
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } });
  if (!org) throw new Error("No such business");
  const on = new Set((arg("activate") ?? "").split(",").map((k) => k.trim()).filter(Boolean));

  for (const message of MONEY_MESSAGES) {
    for (const channel of message.email ? (["WHATSAPP", "EMAIL"] as const) : (["WHATSAPP"] as const)) {
      const existing = await prisma.communicationTemplate.findFirst({
        where: { orgId, key: message.key, channel },
        select: { id: true, isActive: true, metaTemplateName: true },
      });
      // One that is on stays on, unless Meta knows it by another name now.
      const keepOn = Boolean(existing?.isActive && (channel === "EMAIL" || existing.metaTemplateName === message.name));
      const data = {
        orgId,
        key: message.key,
        channel,
        label: message.label,
        subject: channel === "EMAIL" ? message.email!.subject : null,
        body: moneyMessageBody(message, org.name),
        variables: JSON.stringify(moneyMessageBlanks(message)),
        metaTemplateName: channel === "WHATSAPP" ? message.name : null,
        metaLanguageCode: channel === "WHATSAPP" ? "en" : null,
        isActive: keepOn || on.has("all") || on.has(message.key),
      };
      if (existing) await prisma.communicationTemplate.update({ where: { id: existing.id }, data });
      else await prisma.communicationTemplate.create({ data });
      console.log(`${message.key} ${channel}: ${data.isActive ? "on" : "off"}`);
    }
  }
}

main()
  .catch((err) => { console.error(err instanceof Error ? err.message : err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
