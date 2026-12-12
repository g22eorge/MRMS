import { MenuActionLink, MenuSection } from "@/components/shared/RowActionsMenu";
import { callableNumbers, phoneWhatsAppHref } from "@/lib/phone";

/**
 * The "Get in touch" part of a row menu: call each number, WhatsApp the first,
 * email. Nothing at all when there is no way to reach the person.
 */
export function ContactMenuItems({
  phone,
  email,
  whatsapp: offerWhatsApp = true,
}: {
  phone?: string | null;
  email?: string | null;
  /** False where the menu already sends a WhatsApp of its own. */
  whatsapp?: boolean;
}) {
  const numbers = callableNumbers(phone);
  const whatsapp = offerWhatsApp && numbers[0] ? phoneWhatsAppHref(numbers[0].href.slice("tel:".length)) : null;
  if (numbers.length === 0 && !email) return null;
  return (
    <>
      <MenuSection label="Get in touch" />
      <div className="py-1 text-left">
        {numbers.map((n) => (
          <MenuActionLink key={n.href} href={n.href} icon="call" tone="accent">Call {n.display}</MenuActionLink>
        ))}
        {whatsapp ? <MenuActionLink href={whatsapp} icon="whatsapp" external>WhatsApp</MenuActionLink> : null}
        {email ? <MenuActionLink href={`mailto:${email}`} icon="email">Email {email}</MenuActionLink> : null}
      </div>
    </>
  );
}
