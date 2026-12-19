const buildLinkCloseMap = (tokens, startIdx, endIdx) => {
  const closeMap = new Map()
  const stack = []
  const max = tokens ? tokens.length - 1 : -1
  const from = startIdx > 0 ? startIdx : 0
  const to = endIdx < max ? endIdx : max
  for (let i = from; i <= to; i++) {
    const token = tokens[i]
    if (!token) continue
    if (token.type === 'link_open') {
      stack.push(i)
      continue
    }
    if (token.type !== 'link_close' || stack.length === 0) continue
    closeMap.set(stack.pop(), i)
  }
  return closeMap
}

export { buildLinkCloseMap }
