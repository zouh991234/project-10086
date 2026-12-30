import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import config from './capacitor.config.json' with { type: 'json' }
import manifest from './package.json' with { type: 'json' }

process.chdir(import.meta.dirname)
const { appId, appName, webDir, android, ios } = config
const gradle = join(android.path, 'app/build.gradle')
const xcode = join(ios.path, 'App/App.xcodeproj/project.pbxproj')
const strings = join(android.path, 'app/src/main/res/values/strings.xml')
const plist = join(ios.path, 'App/App/Info.plist')
const read = (file) => readFileSync(file, 'utf8')

function cap(platform, ...options) {
  const args = existsSync(config[platform].path) ? ['sync', platform] : ['add', platform, ...options]
  execFileSync(process.execPath, ['node_modules/@capacitor/cli/bin/capacitor', ...args], {
    env: { ...process.env, CAP_TELEMETRY_DISABLED: '1', CAPACITOR_COCOAPODS_PATH: 'pod' },
    stdio: 'inherit',
    windowsHide: true,
  })
}

// cap sync 会更新 Web 资源，但已有工程可能保留创建时的原生显示名。
function checkDisplayNames({ sync = false } = {}) {
  // 跳过注释，先按键计数。值类型不对的同名项也算重复。
  const androidField = /<!--[\s\S]*?-->|<string name="([^"]+)"(?:>([^<]*)<\/string>)?/dg
  const iosField = /<!--[\s\S]*?-->|<key>([^<]+)<\/key>(?:\s*<string>([^<]*)<\/string>)?/dg
  const changes = new Map()
  for (const [file, key, pattern] of [
    [strings, 'app_name', androidField],
    [strings, 'title_activity_main', androidField],
    [plist, 'CFBundleDisplayName', iosField],
  ]) {
    const xml = changes.get(file) ?? read(file)
    const [field, duplicate] = [...xml.matchAll(pattern)].filter(([, name]) => name === key)
    assert(field && !duplicate, `${file} 模板中应有且仅有一个 ${key}`)
    assert(field[2] !== undefined, `${file} 模板中的 ${key} 应为字符串`)
    if (field[2] === appName) continue
    assert(sync, `${file} 中的 ${key} 与 appName 不一致`)
    const [start, end] = field.indices[2]
    changes.set(file, xml.slice(0, start) + appName + xml.slice(end))
  }
  for (const [file, xml] of changes) writeFileSync(file, xml)
}

function fileList(root) {
  return readdirSync(root, { recursive: true })
    .filter((file) => statSync(join(root, file)).isFile())
    .sort()
}

function verify(platform, assets) {
  const native = JSON.parse(read(join(assets, 'capacitor.config.json')))
  assert.equal(native.appId, appId)
  assert.equal(native.appName, appName)
  assert.equal(native.webDir, webDir)
  assert.equal(native.server, undefined)
  const target = join(assets, 'public')
  // 未接入 Cordova 插件时，Capacitor 会额外生成两个空文件。
  const placeholders = ['cordova.js', 'cordova_plugins.js']
  assert.deepEqual(fileList(target), [...files, ...placeholders].sort(), `${platform} 资源清单不符`)
  for (const file of placeholders) assert.equal(statSync(join(target, file)).size, 0)
  let total = 0
  for (const file of files) {
    const data = readFileSync(join(webDir, file))
    assert(data.equals(readFileSync(join(target, file))), `${platform} 文件内容不符 ${file}`)
    total += data.length
  }
  console.log(`${platform} 与 dist 逐字节一致，${files.length} 个文件，共 ${total} 字节`)
}

assert.equal(webDir, '../dist')
assert.equal(android.path, '.local/android')
assert.equal(ios.path, '.local/ios')
assert.equal(config.server, undefined, '移动端只加载本地构建')
assert(existsSync(join(webDir, 'index.html')), '请先在仓库根运行 npm run build')
const files = fileList(webDir)

if (!process.argv.includes('--verify')) {
  cap('android')
  cap('ios', '--packagemanager', 'Cocoapods')
  checkDisplayNames({ sync: true })
  // 两端模板默认版本均为 1.0，保持调试和发布配置的显示版本一致。
  writeFileSync(gradle, read(gradle).replace(/versionName "[^"]+"/, `versionName "${manifest.version}"`))
  writeFileSync(
    xcode,
    read(xcode).replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${manifest.version};`),
  )
}

checkDisplayNames()
const settings = read(join(android.path, 'capacitor.settings.gradle'))
assert(read(gradle).includes(`applicationId "${appId}"`))
assert(read(gradle).includes(`versionName "${manifest.version}"`))
assert(settings.includes("new File('../../node_modules/@capacitor/android/capacitor')"))
const project = read(xcode)
const podfile = read(join(ios.path, 'App/Podfile'))
assert.equal(project.split(`PRODUCT_BUNDLE_IDENTIFIER = ${appId};`).length - 1, 2)
assert.equal(project.split(`MARKETING_VERSION = ${manifest.version};`).length - 1, 2)
assert(podfile.includes("pod 'Capacitor', :path => '../../../node_modules/@capacitor/ios'"))
verify('Android', join(android.path, 'app/src/main/assets'))
verify('iOS', join(ios.path, 'App/App'))
