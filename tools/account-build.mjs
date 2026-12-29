import { mkdirSync, writeFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { build } from 'esbuild'

const { outputFiles, metafile } = await build({
  entryPoints: ['server/entry.mjs'],
  outfile: 'dist-server/account.mjs',
  platform: 'node',
  target: 'node24.9',
  format: 'esm',
  bundle: true,
  // 账号基础模块也有独立调试入口。合包后不能同时启动未配置游戏规则的第二个服务。
  define: { 'import.meta.main': 'false' },
  charset: 'utf8',
  minify: true,
  write: false,
  metafile: true,
})

const [output] = Object.values(metafile.outputs)
if (outputFiles.length !== 1 || output.imports.some(({ path }) => !isBuiltin(path))) {
  throw new Error('账号服务必须为单文件，仅能外部引用 Node.js 内置模块')
}
for (const input of Object.keys(output.inputs)) {
  if (
    !/^(?:server\/|tools\/|data\/|src\/(?:core|storage|achievements|player)\/)/.test(input) ||
    /(?:^|\/)test\.|\.test\.|\.(?:webp|png|svg)$/.test(input)
  ) {
    throw new Error(`请检查服务端依赖 ${input}`)
  }
}
mkdirSync('dist-server', { recursive: true })
writeFileSync(outputFiles[0].path, outputFiles[0].contents)
console.log(`账号服务 dist-server/account.mjs，共 ${outputFiles[0].contents.length} 字节`)
