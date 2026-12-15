/**
 * The supplier a form is saved with.
 *
 * A name typed into "New supplier" and not yet added used to be dropped when
 * the form was saved, leaving the goods with no supplier and no bill. It now
 * counts: it is the supplier, matched to one already listed under that name
 * or added as a new one.
 */
export type SupplierChoice =
  | { kind: "picked"; id: string }
  | { kind: "create"; name: string }
  | { kind: "none" };

export function chooseSupplier(
  selectedId: string,
  draftName: string,
  suppliers: ReadonlyArray<{ id: string; name: string }>,
): SupplierChoice {
  const draft = draftName.trim().replace(/\s+/g, " ");
  if (draft.length >= 2) {
    const key = draft.toLowerCase();
    const same = suppliers.find((s) => s.name.trim().replace(/\s+/g, " ").toLowerCase() === key);
    return same ? { kind: "picked", id: same.id } : { kind: "create", name: draft };
  }
  return selectedId ? { kind: "picked", id: selectedId } : { kind: "none" };
}
