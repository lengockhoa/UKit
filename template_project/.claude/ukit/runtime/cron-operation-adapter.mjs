// Capability adapters normalize native results; completion consumes their common receipt shape.
const ID = /^[a-f0-9-]{8,36}$/i;
function responseText(response) {
  if (typeof response === 'string') return response.trim();
  if (response?.content !== undefined && (!Array.isArray(response.content)
    || !response.content.every((c) => c?.type === 'text' && typeof c.text === 'string'))) return '';
  if (typeof response?.output === 'string') return response.output.trim();
  if (typeof response?.stdout === 'string') return response.stdout.trim();
  if (Array.isArray(response?.content) && response.content.every((c) => c?.type === 'text' && typeof c.text === 'string')) {
    return response.content.map((c) => c.text).join('\n').trim();
  }
  return '';
}
const capabilities = {
  CronDelete: { domain: 'scheduled-job', role: 'mutation', normalize(input, response) {
    const target = typeof input?.id === 'string' && ID.test(input.id) ? input.id.toLowerCase() : null;
    return { target, accepted: Boolean(target && responseText(response) === `Cancelled ${input.id}`) };
  } },
  CronList: { domain: 'scheduled-job', role: 'state', normalize(_input, response) {
    const body = response?.details && Object.hasOwn(response.details, 'jobs') ? response.details : response;
    const structured = body != null && typeof body === 'object' && Object.hasOwn(body, 'jobs');
    const jobs = Array.isArray(body?.jobs) ? body.jobs : null;
    const ids = jobs && jobs.length <= 256 && jobs.every((job) => typeof job?.id === 'string' && ID.test(job.id))
      ? jobs.map((job) => job.id.toLowerCase()) : null;
    const partial = [body, response].some((value) => value?.partial === true || value?.hasMore === true
      || Boolean(value?.nextCursor) || value?.complete === false);
    const supportedContent = response?.content === undefined || (Array.isArray(response.content)
      && response.content.every((c) => c?.type === 'text' && typeof c.text === 'string'));
    const valid = !partial && supportedContent
      && (structured ? ids !== null : /^No scheduled jobs\.?$/.test(responseText(response)));
    return { target: null, state: 'absent', presentTargets: valid ? ids || [] : null, complete: valid, accepted: valid };
  } },
};
export function cronOperationReceipt(toolName, input, response, transportSuccess, { sessionId, harness } = {}) {
  const capability = capabilities[toolName];
  if (!capability) return null;
  const normalized = capability.normalize(input, response);
  const { accepted, ...state } = normalized;
  const scope = typeof sessionId === 'string' && sessionId.trim() ? `session:${sessionId.trim()}` : null;
  return { kind: 'operation', success: transportSuccess === true && accepted && Boolean(scope),
    transportSuccess: transportSuccess === true, harness,
    operation: { domain: capability.domain, role: capability.role, scope, ...state } };
}
