export interface LegalSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface LegalDocument {
  title: string;
  /** Must match the matching constant in packages/validation/src/legal.ts. */
  version: string;
  effectiveDate: string;
  intro: string;
  sections: LegalSection[];
}
