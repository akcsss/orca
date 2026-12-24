/* oxlint-disable -- throwaway proof scripts on a branch that is never merged */
// gen.mjs DIR : deterministic terminal output of four kinds
import fs from 'node:fs'
const d = process.argv[2]
fs.mkdirSync(d, { recursive: true })
let s = 7
const r = (n) => (s = (s * 1103515245 + 12345) & 0x7fffffff) % n
const W =
    'src test build error warning module resolved handler output session cache index render update watch file passed failed queue'.split(
      ' '
    ),
  w = (n) => Array.from({ length: n }, () => W[r(W.length)]).join(' ')
const U = [
  '漢字かな交じり文',
  'Привет мир',
  'é̂ combining ñ',
  '😀🚀👩‍💻',
  '한국어 텍스트',
  '→ ✓ ✗ │ └─'
]
const K = {
  plain: (i) => `[${i}] ${w(4 + r(12))} ${r(1e6)}ms\r\n`,
  colour: (i) =>
    `\x1b[3${1 + r(7)}m${w(2)}\x1b[0m \x1b[1;38;5;${r(256)}m${w(3)}\x1b[0m \x1b[48;2;${r(256)};${r(256)};${r(256)}m${w(2)}\x1b[m ${i}\r\n`,
  redraw: (i) =>
    `\x1b[${1 + r(29)};${1 + r(60)}H\x1b[K${w(5)}\x1b[${1 + r(29)};1H\x1b[2K> ${w(6)} ${i}`,
  unicode: (i) => `${U[r(U.length)]} ${w(3)} ${U[r(U.length)]} ${i}\r\n`
}
for (const [k, f] of Object.entries(K))
  for (const [n, z] of [
    ['1m', 1e6],
    ['8m', 8e6],
    ['23m', 23e6]
  ]) {
    const o = []
    let b = 0,
      i = 0
    while (b < z) {
      const l = f(i++)
      b += Buffer.byteLength(l)
      o.push(l)
    }
    fs.writeFileSync(`${d}/${k}-${n}`, o.join(''))
  }
