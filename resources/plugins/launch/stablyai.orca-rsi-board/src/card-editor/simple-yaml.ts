// Browser-safe minimal YAML subset parser for Experiment Cards (zero external dependencies).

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
    return inner ? splitTopLevel(inner, ',').map((item) => parseScalar(item)) : []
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
      obj[String(parseScalar(pair.slice(0, idx)))] = parseScalar(pair.slice(idx + 1))
    }
    return obj
  }
  return s
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseSimpleYaml(text: string): Record<string, unknown> {
  const rawLines = text.replace(/\r\n/g, '\n').split('\n')
  const lines: { indent: number; text: string; lineNo: number }[] = []
  for (let i = 0; i < rawLines.length; i += 1) {
    const cleaned = stripComment(rawLines[i])
    if (!cleaned.trim()) {
      continue
    }
    lines.push({
      indent: cleaned.length - cleaned.trimStart().length,
      text: cleaned.trim(),
      lineNo: i + 1
    })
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
    return first.text === '-' || first.text.startsWith('- ')
      ? parseSequence(first.indent)
      : parseMapping(first.indent)
  }

  function parseBlockScalar(parentIndent: number): string {
    const collected: string[] = []
    let blockIndent: number | null = null
    let rawIdx = lines[pos - 1].lineNo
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
        arr.push(pos < lines.length && lines[pos].indent > baseIndent ? parseBlock(lines[pos].indent) : null)
        continue
      }
      const colonIdx = findTopLevelColon(rest)
      if (colonIdx > 0 && !rest.startsWith('{') && !rest.startsWith('[')) {
        const obj: Record<string, unknown> = {}
        const key = String(parseScalar(rest.slice(0, colonIdx)))
        const valRaw = rest.slice(colonIdx + 1).trim()
        obj[key] = valRaw
          ? parseScalar(valRaw)
          : pos < lines.length && lines[pos].indent > baseIndent + 2
            ? parseBlock(lines[pos].indent)
            : null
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
