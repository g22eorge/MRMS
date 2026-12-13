/** One line: the mail service refuses a subject with a line break in it. */
export function oneLineSubject(subject: string): string {
  return subject.replace(/\s+/g, " ").trim();
}
