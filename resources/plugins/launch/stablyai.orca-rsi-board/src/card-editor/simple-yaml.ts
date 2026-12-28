// Browser-safe YAML subset parser and lossless recursive serializer.
// Mirrors core/skills/experiment-intake/scripts/card.mjs with zero Node.js dependencies.

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v)
}

function stripComment(line: string): string {
  let inSingle = false
  let inDouble = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle
    } else if (ch === '"' && !inSingle && line[i - 1] !== '\\') {
      inDouble = !inDouble
    } else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i)
    }
  }
  return line
}

function splitTopLevel(text: string, sep = ','): string[] {
  const parts: string[] = []
  let cur = ''
  let depthBrace = 0
  let depthBracket = 0
  let inSingle = false
  let inDouble = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle
    } else if (ch === '"' && !inSingle && text[i - 1] !== '\\') {
      inDouble = !inDouble
    } else if (!inSingle && !inDouble) {
      if (ch === '{') {
        depthBrace += 1
      } else if (ch === '}') {
        depthBrace -= 1
      } else if (ch === '[') {
        depthBracket += 1
      } else if (ch === ']') {
        depthBracket -= 1
      } else if (ch === sep && depthBrace === 0 && depthBracket === 0) {
        parts.push(cur.trim())
        cur = ''
        continue
      }
    }
    cur += ch
  }
  if (cur.trim().length > 0) {
    parts.push(cur.trim())
  }
  return parts
}

function findTopLevelColon(text: string): number {
  let depthBrace = 0
  let depthBracket = 0
  let inSingle = false
  let inDouble = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle
    } else if (ch === '"' && !inSingle && text[i - 1] !== '\\') {
      inDouble = !inDouble
    } else if (!inSingle && !inDouble) {
      if (ch === '{') {
        depthBrace += 1
      } else if (ch === '}') {
        depthBrace -= 1
      } else if (ch === '[') {
        depthBracket += 1
      } else if (ch === ']') {
        depthBracket -= 1
      } else if (
        ch === ':' &&
        depthBrace === 0 &&
        depthBracket === 0 &&
        (i + 1 === text.length || /\s/.test(text[i + 1]))
      ) {
        return i
      }
    }
  }
  return -1
}

function parseScalar(raw: string): unknown {
  const s = raw.trim()
  if (s === '' || s === 'null' || s === '~') {
    return null
  }
  if (s === 'true') {
    return true
  }
  if (s === 'false') {
    return false
  }
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d{1,3})?$/.test(s)) {
    const n = Number(s)
    if (Number.isFinite(n) && (s.includes('.') || /[eE]/.test(s) || Number.isSafeInteger(n))) {
      return n
    }
  }
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    if (s.startsWith('"')) {
      try {
        return JSON.parse(s)
      } catch {
        return s.slice(1, -1)
      }
    }
    return s.slice(1, -1).replace(/''/g, "'")
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim()
    if (!inner) {
      return []
    }
    return splitTopLevel(inner, ',').map((item) => parseScalar(item))
  }
  if (s.startsWith('{') && s.endsWith('}')) {
    const inner = s.slice(1, -1).trim()
    const obj: Record<string, unknown> = {}
    if (!inner) {
      return obj
    }
    for (const pair of splitTopLevel(inner, ',')) {
      const idx = findTopLevelColon(pair)
      if (idx < 0) {
        throw new Error(`无效的内联映射项: ${pair}`)
      }
      const k = parseScalar(pair.slice(0, idx))
      const v = parseScalar(pair.slice(idx + 1))
      obj[String(k)] = v
    }
    return obj
  }
  return s
}

export function parseSimpleYaml(text: string): Record<string, unknown> {
  const rawLines = text.replace(/\r\n/g, '\n').split('\n')
  const lines: { indent: number; text: string; lineNo: number }[] = []
  for (let i = 0; i < rawLines.length; i += 1) {
    const cleaned = stripComment(rawLines[i])
    if (!cleaned.trim()) {
      continue
    }
    const indent = cleaned.length - cleaned.trimStart().length
    lines.push({ indent, text: cleaned.trim(), lineNo: i + 1 })
  }

  let pos = 0

  function parseBlock(expectedIndent: number): unknown {
    if (pos >= lines.length) {
      return null
    }
    const first = lines[pos]
    if (first.indent < expectedIndent) {
      return null
    }
    if (first.text === '-' || first.text.startsWith('- ')) {
      return parseSequence(first.indent)
    }
    return parseMapping(first.indent)
  }

  function parseBlockScalar(parentIndent: number): string {
    const startLineIdx = lines[pos - 1].lineNo
    const collected: string[] = []
    let blockIndent: number | null = null
    let rawIdx = startLineIdx
    while (rawIdx < rawLines.length) {
      const rawLine = rawLines[rawIdx]
      if (!rawLine.trim()) {
        collected.push('')
        rawIdx += 1
        continue
      }
      const ind = rawLine.length - rawLine.trimStart().length
      if (ind <= parentIndent) {
        break
      }
      if (blockIndent === null) {
        blockIndent = ind
      }
      collected.push(rawLine.slice(Math.min(blockIndent, ind)))
      rawIdx += 1
    }
    while (pos < lines.length && lines[pos].lineNo <= rawIdx) {
      pos += 1
    }
    return collected.join('\n').trimEnd()
  }

  function parseSequence(baseIndent: number): unknown[] {
    const arr: unknown[] = []
    while (pos < lines.length && lines[pos].indent === baseIndent) {
      const line = lines[pos]
      if (!(line.text === '-' || line.text.startsWith('- '))) {
        break
      }
      const rest = line.text === '-' ? '' : line.text.slice(2).trim()
      pos += 1
      if (!rest) {
        if (pos < lines.length && lines[pos].indent > baseIndent) {
          arr.push(parseBlock(lines[pos].indent))
        } else {
          arr.push(null)
        }
        continue
      }
      const colonIdx = findTopLevelColon(rest)
      if (colonIdx > 0 && !rest.startsWith('{') && !rest.startsWith('[')) {
        const obj: Record<string, unknown> = {}
        const key = String(parseScalar(rest.slice(0, colonIdx)))
        const valRaw = rest.slice(colonIdx + 1).trim()
        if (valRaw === '|' || valRaw === '|-') {
          obj[key] = parseBlockScalar(baseIndent)
        } else if (valRaw) {
          obj[key] = parseScalar(valRaw)
        } else if (pos < lines.length && lines[pos].indent > baseIndent) {
          obj[key] = parseBlock(lines[pos].indent)
        } else {
          obj[key] = null
        }
        while (pos < lines.length && lines[pos].indent > baseIndent) {
          const sub = lines[pos]
          const c2 = findTopLevelColon(sub.text)
          if (c2 < 0) {
            break
          }
          const k2 = String(parseScalar(sub.text.slice(0, c2)))
          const v2Raw = sub.text.slice(c2 + 1).trim()
          pos += 1
          if (v2Raw === '|' || v2Raw === '|-') {
            obj[k2] = parseBlockScalar(sub.indent)
          } else if (v2Raw) {
            obj[k2] = parseScalar(v2Raw)
          } else if (pos < lines.length && lines[pos].indent > sub.indent) {
            obj[k2] = parseBlock(lines[pos].indent)
          } else {
            obj[k2] = null
          }
        }
        arr.push(obj)
      } else {
        arr.push(parseScalar(rest))
      }
    }
    return arr
  }

  function parseMapping(baseIndent: number): Record<string, unknown> {
    const obj: Record<string, unknown> = {}
    while (pos < lines.length && lines[pos].indent === baseIndent) {
      const line = lines[pos]
      if (line.text === '-' || line.text.startsWith('- ')) {
        break
      }
      const colonIdx = findTopLevelColon(line.text)
      if (colonIdx < 0) {
        throw new Error(`YAML 第 ${line.lineNo} 行缺少冒号分隔符: ${line.text}`)
      }
      const key = String(parseScalar(line.text.slice(0, colonIdx)))
      const valRaw = line.text.slice(colonIdx + 1).trim()
      pos += 1
      if (valRaw === '|' || valRaw === '|-') {
        obj[key] = parseBlockScalar(baseIndent)
      } else if (valRaw !== '') {
        obj[key] = parseScalar(valRaw)
      } else if (pos < lines.length && lines[pos].indent > baseIndent) {
        obj[key] = parseBlock(lines[pos].indent)
      } else {
        obj[key] = null
      }
    }
    return obj
  }

  const parsed = parseBlock(0)
  return isPlainRecord(parsed) ? parsed : {}
}

export function formatFlowScalar(val: unknown): string {
  if (val === null || val === undefined) {
    return 'null'
  }
  if (typeof val === 'number' || typeof val === 'boolean') {
    return String(val)
  }
  const s = String(val)
  if (s === '') {
    return '""'
  }
  if (
    /[,[\]{}#:"'\n\r]/.test(s) ||
    /^\s|\s$/.test(s) ||
    ['true', 'false', 'null', '~'].includes(s) ||
    /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d{1,3})?$/.test(s)
  ) {
    return JSON.stringify(s)
  }
  return s
}

export function formatTopScalar(val: string, indent = 0): string {
  if (!val) {
    return '""'
  }
  if (val.includes('\n')) {
    const pad = ' '.repeat(indent + 2)
    return `|\n${val
      .split('\n')
      .map((l) => `${pad}${l}`)
      .join('\n')}`
  }
  if (
    /^[\s[{'"#]|:\s|\s#|[\s]$/.test(val) ||
    ['true', 'false', 'null', '~'].includes(val) ||
    /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d{1,3})?$/.test(val)
  ) {
    return JSON.stringify(val)
  }
  return val
}

function isSimplePrimitive(v: unknown): boolean {
  if (v === null || v === undefined || typeof v === 'number' || typeof v === 'boolean') {
    return true
  }
  return typeof v === 'string' && !v.includes('\n')
}

function isFlowSafeObject(obj: Record<string, unknown>): boolean {
  for (const val of Object.values(obj)) {
    if (isSimplePrimitive(val)) {
      continue
    }
    if (Array.isArray(val) && val.every((item) => isSimplePrimitive(item))) {
      continue
    }
    return false
  }
  return true
}

function formatFlowValue(val: unknown): string {
  if (Array.isArray(val)) {
    return `[${val.map((item) => formatFlowValue(item)).join(', ')}]`
  }
  if (isPlainRecord(val)) {
    const pairs = Object.entries(val)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${formatFlowScalar(k)}: ${formatFlowValue(v)}`)
    return `{${pairs.join(', ')}}`
  }
  return formatFlowScalar(val)
}

export function formatInlineMap(entries: [string, unknown][], preserveEmpty = false): string {
  const filtered = preserveEmpty
    ? entries.filter(([, v]) => v !== undefined)
    : entries.filter(([, v]) => v !== undefined && v !== null && v !== '')
  return `{${filtered.map(([k, v]) => `${formatFlowScalar(k)}: ${formatFlowValue(v)}`).join(', ')}}`
}

export function formatInlineList(items: unknown[]): string {
  return `[${items.map((x) => formatFlowValue(x)).join(', ')}]`
}

function serializeNestedMapping(obj: Record<string, unknown>, indent: number): string[] {
  const out: string[] = []
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) {
      continue
    }
    out.push(...serializeYamlField(k, v, indent))
  }
  return out
}

/** Losslessly serialize any YAML field (scalars, nested mappings, arrays of objects/arrays, multiline text). */
export function serializeYamlField(key: string, val: unknown, indent = 0): string[] {
  const pad = ' '.repeat(indent)
  const safeKey = formatFlowScalar(key)
  if (val === null || val === undefined) {
    return [`${pad}${safeKey}: null`]
  }
  if (typeof val === 'number' || typeof val === 'boolean') {
    return [`${pad}${safeKey}: ${String(val)}`]
  }
  if (typeof val === 'string') {
    return [`${pad}${safeKey}: ${formatTopScalar(val, indent)}`]
  }
  if (Array.isArray(val)) {
    if (val.length === 0) {
      return [`${pad}${safeKey}: []`]
    }
    if (val.every((item) => isSimplePrimitive(item))) {
      return [`${pad}${safeKey}: ${formatInlineList(val)}`]
    }
    const out = [`${pad}${safeKey}:`]
    const itemPad = ' '.repeat(indent + 2)
    for (const item of val) {
      if (isSimplePrimitive(item)) {
        out.push(`${itemPad}- ${formatFlowScalar(item)}`)
      } else if (Array.isArray(item) && item.every((sub) => isSimplePrimitive(sub))) {
        out.push(`${itemPad}- ${formatInlineList(item)}`)
      } else if (isPlainRecord(item) && isFlowSafeObject(item)) {
        out.push(`${itemPad}- ${formatFlowValue(item)}`)
      } else if (isPlainRecord(item)) {
        out.push(`${itemPad}-`)
        out.push(...serializeNestedMapping(item, indent + 4))
      } else {
        out.push(`${itemPad}- ${formatFlowValue(item)}`)
      }
    }
    return out
  }
  if (isPlainRecord(val)) {
    const entries = Object.entries(val).filter(([, v]) => v !== undefined)
    if (entries.length === 0) {
      return [`${pad}${safeKey}: {}`]
    }
    const out = [`${pad}${safeKey}:`]
    for (const [subKey, subVal] of entries) {
      out.push(...serializeYamlField(subKey, subVal, indent + 2))
    }
    return out
  }
  return [`${pad}${safeKey}: ${formatFlowScalar(val)}`]
}
