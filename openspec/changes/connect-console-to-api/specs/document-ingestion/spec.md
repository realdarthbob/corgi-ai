# Spec Delta

## ADDED Requirements

### Requirement: The dog's photo is cut from the document

While parsing a PDF or image document, the AI model SHALL decide whether the document contains a
photograph of the dog it is about and, if so, where it is: the page and a box given as fractions
of that page. Processing SHALL cut exactly that box out of the page and attach it to an accepted
result as the dog's photo. No code SHALL search for or guess a photo the model did not locate.

#### Scenario: Biography with a photo

- **WHEN** an accepted PDF biography has a photograph of its corgi on its second page
- **THEN** the model names page 2 and the photograph's box, and the accepted result carries the
  region of page 2 inside that box as the corgi's photo

#### Scenario: Photo of the dog in an image document

- **WHEN** an accepted PNG or JPEG document shows the corgi in part of the image
- **THEN** the accepted result carries the region of the image inside the box the model gave

#### Scenario: Document without a photo

- **WHEN** the model finds no photograph of the dog in a document
- **THEN** the accepted result carries no photo, and the document is accepted as it would be
  otherwise

#### Scenario: Location outside the page

- **WHEN** the model names a page the document does not have, or a box that is empty or extends
  beyond the page
- **THEN** the result carries no photo, nothing is cropped in its place, and the document is
  accepted as it would be otherwise

#### Scenario: Photo cannot be cut out

- **WHEN** the page cannot be rendered or the image cannot be decoded
- **THEN** the result carries no photo, and the document is accepted as it would be otherwise

#### Scenario: Text documents have no photo

- **WHEN** a plain-text or Markdown document is processed
- **THEN** its result carries no photo, whatever location the model gives

#### Scenario: Rejected document

- **WHEN** a document with a photograph is rejected as not about a corgi
- **THEN** no photo is cut out or stored for it

#### Scenario: Photo location stays out of the reply

- **WHEN** a conversation run parses a document with a photo
- **THEN** neither the photo's location nor its image data is streamed to the client as an
  assistant message
