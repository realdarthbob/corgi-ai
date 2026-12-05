# corgi-registry Specification

## Purpose

Holds each corgi as a durable record of its own, so documents about the same dog accumulate against
one profile instead of creating duplicates, and so clients can list every known corgi without
involving the AI agent.

## Requirements

### Requirement: Corgi record

A corgi SHALL be stored as a record with a stable identifier and a name, and MAY carry a breed, an
age or date of birth, and a description drawn from its documents. A recorded breed SHALL be either
Pembroke Welsh Corgi or Cardigan Welsh Corgi; no other value is storable.

#### Scenario: Corgi created from an accepted document

- **WHEN** a document is accepted for a corgi that is not yet in the registry
- **THEN** a corgi record is created with a stable identifier and the name found for that dog

#### Scenario: Details absent from the document

- **WHEN** an accepted document states no breed, age or description
- **THEN** the corgi record is still created with its name, and the absent details are left empty
  rather than guessed

#### Scenario: Breed outside the two corgi breeds

- **WHEN** a corgi record is stored with a breed that is neither Pembroke nor Cardigan Welsh Corgi
- **THEN** the store refuses it, so no non-corgi breed can be recorded even if the rest of the
  pipeline would have allowed it

### Requirement: One record per corgi

The registry SHALL resolve a document to an existing corgi when it is about a dog already known,
and SHALL create a new record only when it is not, so a corgi is not duplicated by a second
document.

#### Scenario: Second document for a known corgi

- **WHEN** a document is accepted for a corgi whose name already exists in the registry
- **THEN** the existing record is updated rather than a second record created, and the registry
  still reports one corgi for that name

#### Scenario: Name differing only by case or surrounding spaces

- **WHEN** a document is accepted naming a corgi whose stored name differs only in letter case or
  leading and trailing spaces
- **THEN** it resolves to the existing record

#### Scenario: Document for a different corgi

- **WHEN** a document is accepted for a dog whose name is not in the registry
- **THEN** a new corgi record is created and the existing records are unchanged

### Requirement: Updating a corgi preserves known details

When an accepted document adds information about an existing corgi, the registry SHALL keep details
already recorded that the new document does not contradict.

#### Scenario: New document omits a known detail

- **WHEN** a document is accepted for an existing corgi and states nothing about a detail already
  recorded
- **THEN** the recorded detail is retained

#### Scenario: New document supplies a missing detail

- **WHEN** a document is accepted for an existing corgi and supplies a detail the record was
  missing
- **THEN** the record is updated with it

### Requirement: Clients can list the corgis

The system SHALL expose the stored corgis to clients as a list, without requiring the AI agent, so
a frontend can show every known corgi and its details.

#### Scenario: Listing with corgis stored

- **WHEN** a client requests the corgi list while corgis are stored
- **THEN** the response contains every stored corgi with its identifier, name and recorded details

#### Scenario: Listing with nothing stored

- **WHEN** a client requests the corgi list while no corgis are stored
- **THEN** the response is an empty list and reports success, rather than an error

#### Scenario: Rejected documents leave no trace in the list

- **WHEN** a client requests the corgi list after a document was rejected as not about a corgi
- **THEN** no corgi from that document appears in the list
