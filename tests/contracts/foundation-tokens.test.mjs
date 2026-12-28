import assert from 'node:assert/strict'
import { test } from 'node:test'
import { foundationTokens } from '../../src/app/foundation-tokens.ts'

function rgb(hex) { return hex.slice(1).match(/.{2}/g).map(channel => Number.parseInt(channel, 16)) }
function luminance(hex) {
  const linear = rgb(hex).map(channel => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
}
function contrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (values[0] + 0.05) / (values[1] + 0.05)
}
function operationTint(tone, surface) {
  const background = rgb(surface)
  return '#' + rgb(tone).map((channel, index) => Math.round(channel * 0.14 + background[index] * 0.86).toString(16).padStart(2, '0')).join('')
}

test('FVA-01 reference foundation swatches are retained in both themes', () => {
  const keys = ['--canvas', '--panel', '--line', '--text', '--muted', '--primary', '--op-filter', '--op-transform', '--op-export']
  assert.deepEqual(keys.map(key => foundationTokens.dark[key]), ['#171717','#202020','#373737','#f4f4f4','#aeaeae','#50d99a','#b49bfc','#f1b668','#77b5fa'])
  assert.deepEqual(keys.map(key => foundationTokens.light[key]), ['#ffffff','#fcfcfc','#e2e2e2','#1c1c1c','#676767','#08774c','#704bcd','#ac671b','#256ab8'])
})

test('FVA-01 text and interactive boundaries retain contrast, including tinted operation chips', () => {
  for (const [mode, tokens] of Object.entries(foundationTokens)) {
    for (const foreground of ['--text', '--muted']) for (const background of ['--canvas', '--panel']) {
      assert.ok(contrast(tokens[foreground], tokens[background]) >= 4.5, `${mode} ${foreground}/${background}`)
    }
    assert.ok(contrast(tokens['--primary'], tokens['--on-primary']) >= 4.5, `${mode} primary action`)
    for (const background of ['--canvas', '--panel', '--field-bg']) {
      assert.ok(contrast(tokens['--field-border'], tokens[background]) >= 3, `${mode} field border/${background}`)
    }
    for (const operation of ['validate', 'filter', 'transform', 'export']) {
      const tone = tokens[`--op-${operation}`]
      const tint = operationTint(tone, tokens['--panel'])
      assert.ok(contrast(tone, tint) >= 3, `${mode} ${operation} icon`)
      assert.ok(contrast(tokens[`--op-${operation}-text`], tint) >= 4.5, `${mode} ${operation} text`)
    }
  }
})
