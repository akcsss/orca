import { createRequire } from 'node:module'
import path from 'node:path'
import fs from 'node:fs'
const [repo, out] = process.argv.slice(2)
const M = path.join(repo, 'mobile')
const req = createRequire(path.join(M, 'package.json'))
const esbuild = req('esbuild')
const here = import.meta.dirname
const cfg = (rn, web) => ({
  bundle: true, write: false, format: 'iife', target: 'safari16', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' },
  nodePaths: [path.join(M, 'node_modules')], loader: { '.ts': 'ts', '.tsx': 'tsx' },
  plugins: [{ name: 'r', setup(b) {
    b.onResolve({ filter: /^react-native$/ }, () => ({ path: path.join(here, rn) }))
    b.onResolve({ filter: /reserved-regions$/ }, () => ({ path: 'rr', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const subscribeReservedRegionChanges=()=>()=>{}' }))
    b.onResolve({ filter: /^(@m\/|\.)/ }, (a) => {
      const base = a.path.startsWith('@m/') ? path.join(M, 'src', a.path.slice(3)) : path.resolve(a.resolveDir, a.path)
      for (const e of [...(web ? ['.web.tsx', '.web.ts'] : []), '.ts', '.tsx', '']) if (fs.existsSync(base + e) && fs.statSync(base + e).isFile()) return { path: base + e }
    })
  } }]
})
const page = await esbuild.build({ entryPoints: [path.join(here, 'page.tsx')], ...cfg('rn-web.ts', true) })
const shell = await esbuild.build({ entryPoints: [path.join(here, 'shell.ts')], ...cfg('rn-native.ts', false) })
const esc = (s) => s.replace(/<\/script/g, '<\\/script')
fs.writeFileSync(out, `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>html,body{margin:0;height:100%;overflow:hidden;font:16px -apple-system}</style><div id=root></div><script>${esc(page.outputFiles[0].text)}</script><script>${esc(shell.outputFiles[0].text)}</script>`)
