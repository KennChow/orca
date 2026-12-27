import { assert, mockEditorHost, test } from 'orca/testing'
import { startBoardEditorSession } from '../../resources/plugins/launch/stablyai.orca-rsi-board/src/editor/sync.ts'

test('updates editor session when *.serving-board.json changes on disk', async () => {
  const initial = JSON.stringify({ schemaVersion: 1, revision: 1, mainline: { version: 'V0' } })
  const updated = JSON.stringify({ schemaVersion: 1, revision: 2, mainline: { version: 'V1' } })

  const host = mockEditorHost({ text: initial })
  const session = await startBoardEditorSession()
  assert.equal(session.value.data?.revision, 1)
  assert.equal(session.value.data?.mainline?.version, 'V0')

  const seenRevisions: number[] = []
  session.onReplace((next) => {
    if (typeof next.data?.revision === 'number') {
      seenRevisions.push(next.data.revision)
    }
  })

  host.replace(updated)
  await host.flush()
  assert.equal(session.value.data?.revision, 2)
  assert.equal(session.value.data?.mainline?.version, 'V1')
  assert.deepEqual(seenRevisions, [2])

  session.dispose()
  host.dispose()
})
