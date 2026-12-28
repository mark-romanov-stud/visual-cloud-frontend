import assert from 'node:assert/strict'
import { test } from 'node:test'
import { avatarColors, decodeProfileFields, decodeSessionFeatures } from '../../src/contracts/session-features.ts'

test('BE-14 session flags are gated by literal true and legacy sessions default off', () => {
  assert.deepEqual(decodeSessionFeatures({}), { workflowManagement: false, profileEditing: false, cancellation: false, history: false })
  assert.deepEqual(decodeSessionFeatures({workflow_management: true, profile_editing: true, cancellation: true, history: true}),
    { workflowManagement: true, profileEditing: true, cancellation: true, history: true })
  assert.deepEqual(decodeSessionFeatures({workflow_management: 'true', profile_editing: null, cancellation: 1}),
    { workflowManagement: false, profileEditing: false, cancellation: false, history: false })
})

test('BE-14 profile optional fields preserve supported values and reset when absent', () => {
  for (const avatar_color of avatarColors) assert.deepEqual(decodeProfileFields({display_name:'Test name',avatar_color}),{display_name:'Test name',avatar_color})
  assert.deepEqual(decodeProfileFields({display_name:null,avatar_color:null}),{})
  assert.deepEqual(decodeProfileFields({display_name:'bad\nname',avatar_color:'unknown'}),{})
  assert.deepEqual(decodeProfileFields({}),{})
})
