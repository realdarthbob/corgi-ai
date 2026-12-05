import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import { CHUNK_OVERLAP_TOKENS, CHUNK_TOKENS } from '@/constants.ts';
import { countTokens } from '@/indexing/tokens.ts';

interface Section {
  path: string[];
  body: string;
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const FENCE = /^\s*(```|~~~)/;

function sections(markdown: string): Section[] {
  const result: Section[] = [];
  const stack: { level: number; title: string }[] = [];
  let body: string[] = [];
  let path: string[] = [];
  let inFence = false;

  const flush = () => {
    const text = body.join('\n').trim();
    if (text.length > 0) result.push({ path, body: text });
    body = [];
  };

  for (const line of markdown.split('\n')) {
    if (FENCE.test(line)) inFence = !inFence;
    const match = inFence ? null : HEADING.exec(line);
    if (match?.[1] === undefined || match[2] === undefined) {
      body.push(line);
      continue;
    }
    flush();
    const level = match[1].length;
    while ((stack.at(-1)?.level ?? 0) >= level) stack.pop();
    stack.push({ level, title: match[2] });
    path = stack.map((entry) => entry.title);
  }
  flush();
  return result;
}

export async function chunkMarkdown(
  markdown: string,
  budget = CHUNK_TOKENS,
  overlap = CHUNK_OVERLAP_TOKENS
): Promise<string[]> {
  const chunks: string[] = [];
  for (const section of sections(markdown)) {
    const prefix = section.path.length > 0 ? `${section.path.join(' › ')}\n\n` : '';
    // The prefix is embedded with the text, so it counts against the budget.
    const room = Math.max(budget - countTokens(prefix), overlap + 1);
    const splitter = RecursiveCharacterTextSplitter.fromLanguage('markdown', {
      chunkSize: room,
      chunkOverlap: overlap,
      lengthFunction: countTokens
    });
    for (const piece of await splitter.splitText(section.body)) {
      chunks.push(`${prefix}${piece}`);
    }
  }
  return chunks;
}
