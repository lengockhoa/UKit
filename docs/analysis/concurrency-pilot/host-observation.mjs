// Capability evidence only. Not a billing normalizer or an arm usage accumulator.
export function assessHostObservation(events) {
  const fields = ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'];
  const valid = events.filter((event) => event.type === 'assistant'
    && !event.is_api_error_message && !event.error
    && event.message?.model && event.message.model !== '<synthetic>');
  const missingFields = fields.filter((field) => !valid.length || valid.some((event) =>
    !Number.isFinite(event.message?.usage?.[field]) || event.message.usage[field] < 0));
  const error = events.find((event) => event.type === 'result' && event.is_error);
  const finals = events.filter((event) => event.type === 'result');
  const init = events.find((event) => event.type === 'system' && event.subtype === 'init');
  const final = finals.length === 1 ? finals[0] : null;
  const completeFinal = valid.length > 0 && !error && final?.is_error === false
    && final.subagent_stats?.spawned === 0 && init?.mcp_servers?.length === 0
    && init?.tools?.every((tool) => ['Read', 'Edit', 'Write'].includes(tool))
    && fields.every((field) => Number.isFinite(final.usage?.[field]) && final.usage[field] >= 0);
  return {
    ready: completeFinal === true,
    usageSource: completeFinal ? 'final-result-only' : 'message-fields',
    aggregateUsage: completeFinal ? final.usage : null,
    perRequestCoverage: missingFields.length === 0 ? 'visible-message-fields-only' : 'UNKNOWN',
    validGenerationMessages: valid.length,
    observedUsage: valid.length ? valid.map((event) => ({ id: event.message.id, usage: event.message.usage })) : null,
    missingFields,
    apiErrorStatus: error?.api_error_status ?? null,
    error: error?.result ?? null,
    init: events.find((event) => event.type === 'system' && event.subtype === 'init') ?? null,
  };
}
