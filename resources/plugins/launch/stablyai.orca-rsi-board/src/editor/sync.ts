import type { BoardData } from '../protocol'

export type ParsedBoardDoc = {
  raw: string
  data: BoardData | null
  parseError: string | null
}

export function decodeBoardText(text: string): ParsedBoardDoc {
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: board snapshot JSON is rendered defensively with optional chaining on every field.
    return { raw: text, data: JSON.parse(text) as BoardData, parseError: null }
  } catch (err) {
    return {
      raw: text,
      data: null,
      parseError: err instanceof Error ? err.message : String(err)
    }
  }
}

/** Read-only viewer session for *.serving-board.json: outside disk updates always win. */
export function startBoardEditorSession() {
  const doc = orca.document
  if (!doc) {
    throw new Error('serving-board custom editor requires orca.document')
  }
  return doc.session<ParsedBoardDoc>({
    decode: (content) => decodeBoardText(content.kind === 'text' ? content.text : ''),
    encode: (value) => ({ kind: 'text', text: value.raw }),
    merge: (_base, outside) => outside
  })
}
