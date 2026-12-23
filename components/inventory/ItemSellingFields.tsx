import { CodeInput } from "@/components/inventory/CodeInput";

type Defaults = {
  trackSerials?: boolean;
  packName?: string | null;
  packSize?: number | null;
  packBarcode?: string | null;
  wholesalePrice?: number | null;
  wholesaleMinQty?: number | null;
};

/**
 * Pack, wholesale and serial number boxes, the same on the new item form and
 * the item page. The classes are the form's own.
 */
export function ItemSellingFields({
  idPrefix,
  currency,
  labelClass,
  inputClass,
  defaults = {},
  prices = true,
}: {
  idPrefix: string;
  currency: string;
  labelClass: string;
  inputClass: string;
  defaults?: Defaults;
  /** False for someone who may not change prices. */
  prices?: boolean;
}) {
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {prices ? <><div>
          <label htmlFor={id("wholesale")} className={labelClass}>Wholesale price ({currency})</label>
          <input id={id("wholesale")} name="wholesalePrice" inputMode="decimal" defaultValue={defaults.wholesalePrice ?? ""} className={inputClass} />
        </div>
        <div>
          <label htmlFor={id("wholesale-qty")} className={labelClass}>How many to get it</label>
          <input id={id("wholesale-qty")} name="wholesaleMinQty" inputMode="numeric" defaultValue={defaults.wholesaleMinQty ?? ""} className={inputClass} />
        </div></> : null}
        <div>
          <label htmlFor={id("pack-name")} className={labelClass}>Pack name (carton, box)</label>
          <input id={id("pack-name")} name="packName" maxLength={40} defaultValue={defaults.packName ?? ""} className={inputClass} />
        </div>
        <div>
          <label htmlFor={id("pack-size")} className={labelClass}>How many in a pack</label>
          <input id={id("pack-size")} name="packSize" inputMode="numeric" defaultValue={defaults.packSize ?? ""} className={inputClass} />
        </div>
      </div>
      <div>
        <label htmlFor={id("pack-barcode")} className={labelClass}>Barcode on the pack</label>
        <CodeInput id={id("pack-barcode")} name="packBarcode" defaultValue={defaults.packBarcode ?? ""} className={inputClass} />
      </div>
      <div>
        <label htmlFor={id("serials")} className={labelClass}>Keep a serial number for each one</label>
        <select id={id("serials")} name="trackSerials" defaultValue={defaults.trackSerials ? "true" : "false"} className={inputClass}>
          <option value="false">No</option>
          <option value="true">Yes</option>
        </select>
      </div>
    </>
  );
}
