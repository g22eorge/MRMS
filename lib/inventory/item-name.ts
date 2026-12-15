/** Item names are compared without case or extra spaces. */
export const itemNameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
