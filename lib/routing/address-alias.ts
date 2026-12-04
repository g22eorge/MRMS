/**
 * Addresses that were swapped in place for a readable one (see SwapAddress),
 * new path -> the path it replaced. Lets a component that has already loaded
 * something for the old path know the new path is the same page.
 */
export const addressAliases = new Map<string, string>();
