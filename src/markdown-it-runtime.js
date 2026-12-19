import MarkdownIt from 'markdown-it'

const Token = MarkdownIt.Token

if (typeof Token !== 'function') {
  throw new Error('markdown-it Token API is unavailable; markdown-it 15 is required')
}

const cloneTextToken = (source, content) => {
  const token = new Token('text', '', 0)
  Object.assign(token, source)
  token.content = content
  if (source.meta) token.meta = { ...source.meta }
  return token
}

export { Token, cloneTextToken }
