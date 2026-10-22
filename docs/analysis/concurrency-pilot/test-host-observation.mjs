import test from 'node:test';
import assert from 'node:assert/strict';
import { assessHostObservation } from './host-observation.mjs';

test('synthetic API error zero counters are not generation usage evidence', () => {
  const result = assessHostObservation([
    { type: 'system', subtype: 'init', model: 'claude-opus-5-5', tools: ['Read'], mcp_servers: [] },
    { type: 'assistant', is_api_error_message: true, error: 'model_not_found', message: { id: 'fake', model: '<synthetic>', usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } },
    { type: 'result', is_error: true, api_error_status: 404, modelUsage: {} },
  ]);
  assert.equal(result.ready, false);
  assert.equal(result.validGenerationMessages, 0);
  assert.equal(result.observedUsage, null);
  assert.equal(result.apiErrorStatus, 404);
});

test('missing cache field prevents threshold-ready observation', () => {
  const result = assessHostObservation([{ type: 'assistant', message: { id: 'real', model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 2, cache_read_input_tokens: 0 } } }]);
  assert.equal(result.ready, false);
  assert.deepEqual(result.missingFields, ['cache_creation_input_tokens']);
});

test('single successful tool-confined CLI result supplies delayed aggregate without double counting', () => {
  const result = assessHostObservation([
    { type: 'system', subtype: 'init', tools: ['Read'], mcp_servers: [] },
    { type: 'assistant', message: { id: 'real', model: 'opaque', usage: { input_tokens: 0, output_tokens: 0 } } },
    { type: 'result', is_error: false, num_turns: 1, usage: { input_tokens: 3459, output_tokens: 8, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, modelUsage: { alias: { inputTokens: 3459, outputTokens: 8, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 } }, subagent_stats: { spawned: 0 } },
  ]);
  assert.equal(result.ready, true);
  assert.equal(result.usageSource, 'final-result-only');
  assert.equal(result.aggregateUsage.input_tokens, 3459);
  assert.equal(result.perRequestCoverage, 'UNKNOWN');
});

test('explicit complete real usage remains distinguishable from synthetic zeros', () => {
  const result = assessHostObservation([{ type: 'assistant', message: { id: 'real', model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 2, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }]);
  assert.equal(result.ready, false);
  assert.equal(result.validGenerationMessages, 1);
});

test("complete message fields cannot mask missing final cache usage", () => {
 const r=assessHostObservation([{type:"assistant",message:{id:"x",model:"opaque",usage:{input_tokens:1,output_tokens:1,cache_read_input_tokens:0,cache_creation_input_tokens:0}}},{type:"result",is_error:false,usage:{input_tokens:1,output_tokens:1}}]);
 assert.equal(r.ready,false); assert.equal(r.aggregateUsage,null);
});
