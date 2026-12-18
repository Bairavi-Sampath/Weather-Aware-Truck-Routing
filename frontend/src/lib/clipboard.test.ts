// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { copyTextToClipboard } from './clipboard'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('copyTextToClipboard', () => {
  it('writes text with the async clipboard API', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    await copyTextToClipboard('Trip summary')

    expect(writeText).toHaveBeenCalledOnce()
    expect(writeText).toHaveBeenCalledWith('Trip summary')
  })

  it('rejects with a helpful message when clipboard access is unavailable', async () => {
    vi.stubGlobal('navigator', {})

    await expect(copyTextToClipboard('Trip summary')).rejects.toThrow(
      'Clipboard access is not available in this browser.',
    )
  })

  it('propagates a clipboard write failure so the UI can show an error', async () => {
    const writeText = vi
      .fn()
      .mockRejectedValue(new Error('Clipboard permission denied'))
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    await expect(copyTextToClipboard('Trip summary')).rejects.toThrow(
      'Clipboard permission denied',
    )
  })
})
