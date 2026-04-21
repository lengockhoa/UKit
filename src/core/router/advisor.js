export function shouldEscalate(trigger) {
  if (!trigger || typeof trigger !== 'object') {
    return false;
  }

  if (trigger.type === 'user_requested') {
    return true;
  }

  if (trigger.type === 'complexity_detected') {
    return true;
  }

  if (trigger.type === 'retry_exceeded') {
    return (trigger.attempts ?? 0) >= 2;
  }

  if (trigger.type === 'validation_failed') {
    return (trigger.attempts ?? 0) >= 1;
  }

  return false;
}

export async function askAdvisor(request) {
  const strategy = request?.question
    ? `Break the task into verifiable steps, focusing on: ${request.question}`
    : 'Break the task into smaller verifiable steps.';

  return {
    strategy,
    steps: [
      'Restate the goal in one short sentence.',
      'List the smallest changes that can be verified locally.',
      'Run focused checks before expanding the scope.',
    ],
    warnings: [
      'Fallback advisor response used because no external advisor integration is wired in this local runtime.',
    ],
    confidence: 55,
  };
}
