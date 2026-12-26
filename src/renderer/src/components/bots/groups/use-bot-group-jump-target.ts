import { useEffect, useRef, useState } from 'react'
import type { Virtualizer } from '@tanstack/react-virtual'
import type { BotGroupMessage } from '#shared/bots/groups/bot-group'
import type { ProgrammaticScrollMarks } from '@/lib/list-interaction/virtualized-scrolling/programmatic-scroll-marks'
import { useNativeChatViewState } from '../../native-chat/pane/ownership/native-chat-view-memory'

export type BotGroupJumpTarget = {
  messageId?: string
  sequence?: number
  nonce: number
}

const JUMP_HIGHLIGHT_MS = 2400
const MAX_EARLIER_PAGES_FOR_JUMP = 5

/** Handles deep-link jumps from plugins (`botGroups.openMessage`): loads earlier pages if needed,
 *  scrolls the target message into view, and highlights it briefly. */
export function useBotGroupJumpTarget({
  messages,
  isVisible,
  attachedScrollElement,
  virtualizer,
  scrollRef,
  programmaticScrollMarks,
  leaveEnd,
  hasEarlier,
  onLoadEarlier
}: {
  messages: readonly BotGroupMessage[]
  isVisible: boolean
  attachedScrollElement: HTMLDivElement | null
  virtualizer: Virtualizer<HTMLDivElement, Element>
  scrollRef: React.RefObject<HTMLDivElement | null>
  programmaticScrollMarks: ProgrammaticScrollMarks
  leaveEnd: () => void
  hasEarlier: boolean
  onLoadEarlier: () => void
}): string | null {
  const [jumpTarget, setJumpTarget] = useNativeChatViewState<BotGroupJumpTarget | null>(
    'bot-group-jump-to-message',
    null
  )
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const pagesLoadedRef = useRef<{ nonce: number; count: number; lastFirstSeq: number | null }>({
    nonce: 0,
    count: 0,
    lastFirstSeq: null
  })

  useEffect(() => {
    if (!highlightedId) {
      return
    }
    const timer = window.setTimeout(() => setHighlightedId(null), JUMP_HIGHLIGHT_MS)
    return () => window.clearTimeout(timer)
  }, [highlightedId])

  useEffect(() => {
    if (!jumpTarget || !isVisible || !attachedScrollElement || messages.length === 0) {
      return
    }
    const index = messages.findIndex(
      (message) =>
        (jumpTarget.messageId !== undefined && message.id === jumpTarget.messageId) ||
        (jumpTarget.sequence !== undefined && message.sequence === jumpTarget.sequence)
    )
    if (index !== -1) {
      const targetMessage = messages[index]
      leaveEnd()
      virtualizer.scrollToIndex(index, { align: 'center', behavior: 'auto' })
      if (scrollRef.current) {
        programmaticScrollMarks.mark(scrollRef.current.scrollTop)
      }
      setHighlightedId(targetMessage.id)
      setJumpTarget((current) => (current?.nonce === jumpTarget.nonce ? null : current))
      return
    }
    const firstSeq = messages[0]?.sequence ?? null
    const state = pagesLoadedRef.current
    if (state.nonce !== jumpTarget.nonce) {
      state.nonce = jumpTarget.nonce
      state.count = 0
      state.lastFirstSeq = null
    }
    const mightBeEarlier =
      hasEarlier &&
      state.count < MAX_EARLIER_PAGES_FOR_JUMP &&
      (jumpTarget.sequence === undefined || firstSeq === null || jumpTarget.sequence < firstSeq)
    if (mightBeEarlier && state.lastFirstSeq !== firstSeq) {
      state.count += 1
      state.lastFirstSeq = firstSeq
      onLoadEarlier()
      return
    }
    if (!mightBeEarlier) {
      setJumpTarget((current) => (current?.nonce === jumpTarget.nonce ? null : current))
    }
  }, [
    attachedScrollElement,
    hasEarlier,
    isVisible,
    jumpTarget,
    leaveEnd,
    messages,
    onLoadEarlier,
    programmaticScrollMarks,
    scrollRef,
    setJumpTarget,
    virtualizer
  ])

  return highlightedId
}
