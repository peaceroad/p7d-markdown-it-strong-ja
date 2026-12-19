export const makeRng = (seed) => {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 0x100000000
  }
}

const parts = [
  'a', 'b', 'x', 'y', 'z',
  '参照', '崩れ', 'と', '。',
  '(', ')', '[', ']', '_',
  '*', '**', '***', '****',
  '`c*d`', '[x](u)', '[a](v)', '[line  \nbreak](u)',
  '[ref]', '[ref-star]', 'label',
  '[a**a**[x](v)](u)',
  'aa**aa***Text***と*More*bb**bb'
]

const pick = (rng, arr) => arr[(rng() * arr.length) | 0]

export const genCase = (rng) => {
  let src = ''
  const n = 20 + ((rng() * 30) | 0)
  for (let i = 0; i < n; i++) {
    src += pick(rng, parts)
    if (rng() < 0.14) src += ' '
  }
  if (src.indexOf('[') === -1) src += ' ['
  if (src.indexOf(']') === -1) src += '] '
  src += ' **崩れ[参照*ラベル][ref と [x](v) の組み合わせ**\n\n[ref]: u\n'
  return src
}
