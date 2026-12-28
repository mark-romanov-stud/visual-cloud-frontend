import assert from 'node:assert/strict'
import { test } from 'node:test'
import { avatarPalette, displayNameError, profileView, profileDraft, profileChanges, profileMatches, rebaseProfileDraft } from '../../src/profile/model.ts'

test('profile validation follows the trimmed single-line UTF-16 limit', () => {
  for (const name of [null, 'A', ' A ', '🚀'.repeat(20)]) assert.equal(displayNameError(name), undefined)
  for (const name of ['', ' ', 'a'.repeat(41), '🚀'.repeat(21), 'hello\nworld', 'x\u2028y', 'x\u0000y', '\ud800']) assert.ok(displayNameError(name))
})

test('profile changes only contain changed fields and support individual null resets', () => {
  const base = profileDraft({ display_name: 'Alice', avatar_color: 'mint' })
  assert.equal(profileChanges(base, { ...base, displayName: ' Alice ' }), null)
  assert.deepEqual(profileChanges(base, { ...base, displayName: 'New name' }), { display_name: 'New name' })
  assert.deepEqual(profileChanges(base, { ...base, avatarColor: 'blue' }), { avatar_color: 'blue' })
  assert.deepEqual(profileChanges(base, { ...base, displayName: null }), { display_name: null })
  assert.deepEqual(profileChanges(base, { displayName: null, avatarColor: null }), { display_name: null, avatar_color: null })
  assert.equal(profileMatches({ avatar_color: 'mint' }, { display_name: null }), true)
  assert.equal(profileMatches({ display_name: 'Alice' }, { display_name: null }), false)
  assert.deepEqual(rebaseProfileDraft({ display_name: 'Other name', avatar_color: 'rose' }, { display_name: 'Local' }),
    { displayName: 'Local', avatarColor: 'rose' })
})

test('avatar uses authoritative defaults, Unicode code points and exact contract palette', () => {
  assert.deepEqual(profileView({ username: 'owner' }, 'light'), {
    name: 'owner', color: 'violet', initial: 'O', background: '#e3dcff', foreground: '#60489f',
  })
  assert.deepEqual(profileView({ username: 'owner', display_name: '🚀ship', avatar_color: 'mint' }, 'dark'), {
    name: '🚀ship', color: 'mint', initial: '🚀', background: '#193f34', foreground: '#80dfba',
  })
  assert.deepEqual(avatarPalette, {
    violet: { light: ['#e3dcff', '#60489f'], dark: ['#403655', '#d7c6ff'] },
    mint: { light: ['#c6f5e2', '#106341'], dark: ['#193f34', '#80dfba'] },
    blue: { light: ['#d5e9ff', '#245287'], dark: ['#223d58', '#9fceff'] },
    amber: { light: ['#ffebce', '#88501c'], dark: ['#50381e', '#fac481'] },
    rose: { light: ['#ffdce5', '#8a3150'], dark: ['#512f3e', '#ffb2ca'] },
    gray: { light: ['#e4e6eb', '#41434b'], dark: ['#434348', '#f0f0f1'] },
  })
})
