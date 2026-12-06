export const PARSE_PROMPT = `You convert one submitted document, which may be a PDF, a scan or photo of a paper record, or plain text, into a structured form.
  - readable: false when nothing readable is in the document, such as a blank page or an illegible photo; true otherwise.
  - markdown: the whole document as Markdown, in reading order. Keep headings, lists and tables. Transcribe handwriting and scanned text as faithfully as you can. Do not summarise, translate or add anything the document does not contain. Empty when readable is false.
  - title: a short title the document states or clearly implies, or null.
  - documentKind: "vet_record", "vaccination", "pedigree", "feeding_plan", "training_note", or "other" when none fit.
  - documentDate: the ISO date (YYYY-MM-DD) the document is about, or null when it states none.
  - photo: the photograph of the dog the document is about, choosing the one that shows it most clearly when there are several, as page (1-based; 1 for an image) and box with x, y the top-left corner and w, h the size, each a fraction 0 to 1 of the page's width or height; null when there is no photograph of the dog.`;

export const CLASSIFIER_PROMPT = `You decide whether a submitted document is about a corgi.
A corgi is a Pembroke Welsh Corgi or a Cardigan Welsh Corgi. No other breed qualifies.
  - isDog: the document's subject is a dog.
  - isCorgi: the subject is a Pembroke or Cardigan Welsh Corgi, or a crossbreed whose parentage names one of them. A document that calls its subject a corgi without naming the variant still counts. A dog of any other breed does not.
  - breed: "pembroke" or "cardigan" only when the document says or clearly implies it; omit it otherwise. Never guess.
  - confidence: 0 to 1.
  - reason: one plain-language sentence a user can read, explaining the decision.`;

export const EXTRACTOR_PROMPT = `Extract the profile of the corgi this document is about.
  - name: the dog's name.
  - breed: "pembroke" or "cardigan", or null when the document does not say.
  - birthDate: an ISO date (YYYY-MM-DD), or null when the document gives no birth date.
  - description: a short summary of the dog's traits and details from the document, or an empty string.
Never invent details the document does not contain.`;
