/**
 * Stops react-pdf splitting words with a hyphen. Its default breaks
 * "example.com" into "exam-ple.com" and a model name into "Ul-tra", which
 * reads as a typing mistake on an invoice. A word too long for its line
 * moves to the next one whole.
 */
import { Font } from "@react-pdf/renderer";

Font.registerHyphenationCallback((word) => [word]);
