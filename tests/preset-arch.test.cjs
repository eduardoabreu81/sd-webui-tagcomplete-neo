// The UI preset's architecture (javascript/_utils.js): Forge Neo's dropdown shows a preset's name since its preset
// rewrite ("Z-Image-Turbo"), and the architecture itself before it ("zit").
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {resolve} = require('node:path')
const {test} = require('node:test')
const vm = require('node:vm')

const root = resolve(__dirname, '..')
const source = ['javascript/__globals.js', 'javascript/_utils.js']
    .map(file => readFileSync(resolve(root, file), 'utf8')).join('\n;\n')

// A page whose UI Preset dropdown shows `value`, and a tacapi/v1/preset-archs that answers `archs` (null: fails)
function page(value, archs) {
    const input = {value}
    const context = {
        console: {error() {}, warn() {}, log() {}},
        requests: 0,
        gradioApp: () => ({querySelector: selector => (selector === '#forge_ui_preset input' && input.value !== null ? input : null)}),
        fetch: async url => {
            context.requests++
            assert.match(url, /^tacapi\/v1\/preset-archs/)
            if (archs === null) return {status: 500, statusText: 'error'}
            return {status: 200, json: async () => ({...archs})}
        },
    }
    vm.runInNewContext(source + ';this.T = {uiPresetArch, currentUiPreset, loadUiPresetArchs, checkpointIsAnima, get archs() { return uiPresetArchs }}', context)
    context.input = input
    return context
}

test('a name maps to its architecture; a name the map lacks is the architecture itself', () => {
    const archs = {'Z-Image-Turbo': 'zit', 'Anima Fast': 'anima', 'Ideogram': 'ideogram'}
    const {T} = page(null, archs)
    assert.equal(T.uiPresetArch('Z-Image-Turbo', archs), 'zit')
    assert.equal(T.uiPresetArch('Anima Fast', archs), 'anima')
    assert.equal(T.uiPresetArch('anima', {}), 'anima')
    assert.equal(T.uiPresetArch('Anima', {}), 'anima')
    assert.equal(T.uiPresetArch('zit', null), 'zit')
    assert.equal(T.uiPresetArch('toString', {}), 'tostring')
    assert.equal(T.uiPresetArch(null, archs), null)
    assert.equal(T.uiPresetArch('', archs), null)
})

test('new Forge Neo: the preset name is looked up in the loaded map', async () => {
    const context = page('Anima Fast', {'Anima': 'anima', 'Anima Fast': 'anima', 'Z-Image-Turbo': 'zit'})
    const {T} = context
    await T.loadUiPresetArchs()
    assert.equal(T.currentUiPreset(), 'anima')
    context.input.value = 'Z-Image-Turbo'
    assert.equal(T.currentUiPreset(), 'zit')
    context.input.value = null
    assert.equal(T.currentUiPreset(), null)
})

test('a preset added after the map was loaded is asked for once', async () => {
    const archs = {'Anima': 'anima'}
    const context = page('Anima', archs)
    const {T} = context
    await T.loadUiPresetArchs()
    assert.equal(context.requests, 1)
    archs['My Moss'] = 'moss'
    context.input.value = 'My Moss'
    T.currentUiPreset()
    await new Promise(r => setTimeout(r, 0))
    assert.equal(T.currentUiPreset(), 'moss')
    context.input.value = 'Gone'
    T.currentUiPreset(); T.currentUiPreset()
    await new Promise(r => setTimeout(r, 0))
    T.currentUiPreset()
    assert.equal(context.requests, 3)
})

test('older Forge Neo: an empty map, the value is the architecture, and no further requests', async () => {
    const context = page('anima', {})
    const {T} = context
    await T.loadUiPresetArchs()
    assert.equal(T.currentUiPreset(), 'anima')
    context.input.value = 'zit'
    assert.equal(T.currentUiPreset(), 'zit')
    assert.equal(context.requests, 1)
})

test('the map failing to load leaves the value as the architecture', async () => {
    const context = page('anima', null)
    const {T} = context
    await T.loadUiPresetArchs()
    assert.equal(T.archs && Object.keys(T.archs).length, 0)
    assert.equal(T.currentUiPreset(), 'anima')
})
