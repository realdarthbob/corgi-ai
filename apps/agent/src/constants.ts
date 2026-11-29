export const ROUTER = {
  INDEXING: 'indexing',
  SEARCH: 'search'
} as const;

export const ROUTER_PROMPT = `You route requests in a Corgi management system.
  - Choose "${ROUTER.INDEXING}" when the user uploads, saves or updates a document or information about a dog.
  - Choose "${ROUTER.SEARCH}" when the user asks about information that is already stored.`;
