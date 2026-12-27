#!/usr/bin/env node
// Recomputes contentHash for stablyai.orca-rsi-board in resources/plugins/launch/bundled-plugins.json.
import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const REPO_ROOT = resolve(import.meta.dirname, '../../..')
const LAUNCH_ROOT = join(REPO_ROOT, 'resources/plugins/launch')
const PLUGIN_KEY = 'stablyai.orca-rsi-board'
const PLUGIN_DIR = join(LAUNCH_ROOT, PLUGIN_KEY)
const INDEX_PATH = join(LAUNCH_ROOT, 'bundled-plugins.json')

function hashLength(hash, length) {
  const buf = Buffer.allocUnsafe(8)
  buf.writeBigUInt64BE(BigInt(length))
  hash.update(buf)
}

function hashPluginTree(root) {
  const files = []
  const visit = (directory) => {
    const entries = readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0
    )
    for (const entry of entries) {
      if (directory === root && entry.name === '.git') {
        continue
      }
      const entryPath = join(directory, entry.name)
      const meta = lstatSync(entryPath)
      if (meta.isSymbolicLink()) {
        throw new Error(`Bundled plugin contains symlink: ${relative(root, entryPath)}`)
      }
      if (meta.isDirectory()) {
        visit(entryPath)
      } else if (meta.isFile()) {
        files.push({ path: entryPath, size: meta.size })
      }
    }
  }
  visit(root)
  const hash = createHash('sha256').update('orca-plugin-tree-v1\0')
  for (const file of files) {
    const rel = relative(root, file.path).replaceAll('\\', '/')
    hashLength(hash, Buffer.byteLength(rel, 'utf8'))
    hash.update(rel, 'utf8')
    hashLength(hash, file.size)
    hash.update(readFileSync(file.path))
  }
  return hash.digest('hex')
}

const index = JSON.parse(readFileSync(INDEX_PATH, 'utf8'))
const entry = index.plugins.find((p) => p.pluginKey === PLUGIN_KEY)
if (!entry) {
  throw new Error(`Missing ${PLUGIN_KEY} in ${INDEX_PATH}`)
}
const nextHash = hashPluginTree(PLUGIN_DIR)
const changed = entry.contentHash !== nextHash
entry.contentHash = nextHash
if (changed) {
  writeFileSync(INDEX_PATH, `${JSON.stringify(index, null, 2)}\n`, 'utf8')
}
console.log(`${PLUGIN_KEY} contentHash=${nextHash} (${changed ? 'updated' : 'unchanged'})`)
