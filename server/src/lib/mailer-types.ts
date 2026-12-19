export interface EmailContent {
  heading: string;
  paragraphs: string[];
  cta?: { label: string; url: string };
  footnote?: string;
  /** Optional highlighted panel (plain text lines, escaped on render). */
  panel?: { label?: string; lines: string[] };
}
