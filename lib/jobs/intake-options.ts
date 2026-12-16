/** The device types and service types New job and Edit job both offer. */
export const DEVICE_TYPES = [
  { value: "PHONE_ANDROID", label: "Android phone" },
  { value: "PHONE_IPHONE", label: "iPhone" },
  { value: "TABLET", label: "Tablet" },
  { value: "WINDOWS_PC", label: "Windows PC" },
  { value: "MAC", label: "Mac" },
  { value: "OTHER", label: "Other" },
] as const;

export const SERVICE_TYPES = [
  { value: "HARDWARE", label: "Hardware repair" },
  { value: "SOFTWARE", label: "Software service only" },
  { value: "BOTH", label: "Hardware and software" },
] as const;

export const SERVICE_LABEL: Record<string, string> = Object.fromEntries(SERVICE_TYPES.map((s) => [s.value, s.label]));
