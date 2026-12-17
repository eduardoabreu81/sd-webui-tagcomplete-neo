// Where readFile (javascript/_utils.js) finds the tag lists: Gradio 6 serves files under its API prefix, Gradio 4 at the
// root.
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {resolve} = require('node:path')
const {test} = require('node:test')
const vm = require('node:vm')

const source = readFileSync(resolve(__dirname, '..', 'javascript/_utils.js'), 'utf8')

async function requested(gradioConfig) {
    const urls = []
    const context = {
        console,
        document: {addEventListener() {}, querySelector: () => null, querySelectorAll: () => []},
        fetch: async url => {
            urls.push(url)
            return {status: 200, text: async () => 'tags'}
        },
    }
    context.window = {gradio_config: gradioConfig}
    vm.createContext(context)
    vm.runInContext(source, context)
    assert.equal(await context.readFile('tags/danbooru.csv', false, true), 'tags')
    return urls
}

test('Gradio 4 serves files at the root', async () => {
    assert.deepEqual(await requested({version: '4.40.0'}), ['file=tags/danbooru.csv'])
    assert.deepEqual(await requested({api_prefix: ''}), ['file=tags/danbooru.csv'])
    assert.deepEqual(await requested(undefined), ['file=tags/danbooru.csv'])
})

test('Gradio 6 serves files under its API prefix', async () => {
    assert.deepEqual(await requested({api_prefix: '/gradio_api'}), ['gradio_api/file=tags/danbooru.csv'])
})
