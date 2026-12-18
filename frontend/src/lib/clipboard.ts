export async function copyTextToClipboard(text: string): Promise<void> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.writeText !== 'function'
  ) {
    throw new Error('Clipboard access is not available in this browser.')
  }
  await navigator.clipboard.writeText(text)
}
