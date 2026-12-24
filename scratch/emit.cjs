const fs = require('fs'),
  G = process.argv[2]
const o = process.stdout
let stop = false,
  busy = false
process.on('SIGINT', () => {
  stop = true
  if (!busy) o.write('ZidleQ')
})
if (G === 'echo') {
  process.stdin.setRawMode(true)
  process.stdin.on('data', (b) => o.write(b))
  o.write('ZreadyQ')
} else {
  const cache = {}
  const get = (f) => (cache[f] ??= fs.readFileSync(G + '\\' + f))
  let buf = ''
  process.stdin.on('data', async (b) => {
    buf += b
    let i
    while ((i = buf.search(/[\r\n]/)) >= 0) {
      const l = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (!l) continue
      const [mark, ...fs_] = l.split(' ')
      busy = true
      stop = false
      for (let f of fs_) {
        let n = 1
        const x = /^(\d+)\*(.*)/.exec(f)
        if (x) {
          n = +x[1]
          f = x[2]
        }
        for (let z = 0; z < n && !stop; z++) {
          const d = get(f)
          for (let p = 0; p < d.length && !stop; p += 65536) {
            await new Promise((r) => o.write(d.subarray(p, p + 65536), r))
            if (n > 1 && (p >> 16) % 4 === 0) await new Promise(setImmediate)
          }
        }
      }
      busy = false
      o.write('\x1b[0m\r\nZ' + mark + 'Q\r\n')
    }
  })
  o.write('ZreadyQ')
}
