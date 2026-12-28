import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { readRecommendation } from '../../src/launch/forecast-recommendation.ts'

const load = name => JSON.parse(readFileSync(new URL(
  '../../fixtures/forecast-recommendation/' + name + '.json', import.meta.url,
), 'utf8'))
const alternatives = sample => sample.alternatives.map(item => ({
  priority: item.priority, duration: item.predicted_ms, cost: item.predicted_cost,
  evidence: item.evidence_level, uncertainty: item.uncertainty_note,
  allowed: item.launch_allowed, reason: item.blocking_reason,
}))
const decode = sample => readRecommendation(
  sample.recommended_priority, sample.recommendation_reason, alternatives(sample),
)
const none = { recommendedPriority: null, recommendationReason: null }

test('BE-14.6 · preserve only a complete, supported server advisory from handoff examples', () => {
  for (const name of ['sameTime', 'blocked']) {
    const example = load(name)
    assert.deepEqual(decode(example), {
      recommendedPriority: 'CHEAPEST', recommendationReason: example.recommendation_reason,
    })
  }
  for (const name of ['tradeOff', 'missingCost', 'tied', 'legacy']) {
    assert.deepEqual(decode(load(name)), none, name)
  }
})

test('BE-14.6 · suppress malformed, contradictory or incomplete advisories without choosing a mode', () => {
  const valid = load('sameTime')
  const claim = { recommended_priority: 'CHEAPEST', recommendation_reason: 'Server claim.' }
  for (const example of [
    { ...valid, recommendation_reason: null },
    { ...valid, recommendation_reason: '  ' },
    { ...valid, recommendation_reason: 42 },
    { ...valid, recommended_priority: undefined },
    { ...valid, recommended_priority: 'UNKNOWN' },
    { ...valid, recommended_priority: 'BALANCED' },
    { ...load('blocked'), recommended_priority: 'FASTEST' },
    { ...load('tradeOff'), ...claim },
    { ...load('missingCost'), ...claim },
    { ...load('tied'), ...claim },
    { ...valid, alternatives: valid.alternatives.map(item => item.priority === 'BALANCED'
      ? { ...item, evidence_level: 'UNAVAILABLE' } : item) },
    { ...valid, alternatives: valid.alternatives.map(item => item.priority === 'BALANCED'
      ? { ...item, predicted_ms: null } : item) },
    { ...valid, alternatives: valid.alternatives.map(item => item.priority !== 'CHEAPEST'
      ? { ...item, launch_allowed: false } : item) },
    { ...valid, alternatives: valid.alternatives.map(item => item.priority === 'BALANCED'
      ? { ...item, blocking_reason: 'FORECAST_UNAVAILABLE' } : item) },
  ]) assert.deepEqual(decode(example), none)
})

test('BE-14.6 · compare all nine decimal digits, without floating-point or display rounding', () => {
  const sample = load('sameTime')
  sample.alternatives[0].predicted_cost = '10000000000.000000002'
  sample.alternatives[1].predicted_cost = '10000000000.000000003'
  sample.alternatives[2].predicted_cost = '10000000000.000000001'
  assert.equal(decode(sample).recommendedPriority, 'CHEAPEST')
  sample.alternatives[0].predicted_cost = '10000000000.000000000'
  assert.deepEqual(decode(sample), none)
  sample.alternatives[0].predicted_cost = '010000000000.000000001'
  assert.deepEqual(decode(sample), none, 'Equivalent decimal representations are a tie')
  // An equal price alone is not a tie when the advised mode is faster.
  sample.alternatives[0].predicted_ms++
  assert.equal(decode(sample).recommendedPriority, 'CHEAPEST')
})
