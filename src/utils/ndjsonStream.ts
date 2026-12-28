export type NdjsonStreamEvent =
  | {
      type: 'status';
      phase: string;
      message: string;
      current?: number;
      total?: number;
    }
  | { type: 'chunk'; text: string }
  | { type: 'result'; data: Record<string, unknown> }
  | { type: 'complete' }
  | { type: 'error'; code?: string; message: string };

export type ParsedNdjsonLine =
  | { kind: 'empty' }
  | { kind: 'event'; event: NdjsonStreamEvent }
  | { kind: 'malformed' };

export function parseNdjsonEventLine(rawLine: string): ParsedNdjsonLine {
  const line = rawLine.trim();
  if (!line) return { kind: 'empty' };

  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return { kind: 'malformed' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { kind: 'malformed' };
  }

  const evt = parsed as Record<string, unknown>;

  if (evt.type === 'status') {
    if (typeof evt.phase !== 'string' || typeof evt.message !== 'string') {
      return { kind: 'malformed' };
    }
    const statusEvent: Extract<NdjsonStreamEvent, { type: 'status' }> = {
      type: 'status',
      phase: evt.phase,
      message: evt.message,
    };
    if (
      typeof evt.current === 'number' &&
      Number.isInteger(evt.current) &&
      evt.current >= 0
    ) {
      statusEvent.current = evt.current;
    }
    if (
      typeof evt.total === 'number' &&
      Number.isInteger(evt.total) &&
      evt.total >= 0
    ) {
      statusEvent.total = evt.total;
    }
    return { kind: 'event', event: statusEvent };
  }

  if (evt.type === 'chunk') {
    if (typeof evt.text !== 'string') {
      return { kind: 'malformed' };
    }
    return { kind: 'event', event: { type: 'chunk', text: evt.text } };
  }

  if (evt.type === 'result') {
    if (!evt.data || typeof evt.data !== 'object' || Array.isArray(evt.data)) {
      return { kind: 'malformed' };
    }
    return {
      kind: 'event',
      event: { type: 'result', data: evt.data as Record<string, unknown> },
    };
  }

  if (evt.type === 'complete') {
    return { kind: 'event', event: { type: 'complete' } };
  }

  if (evt.type === 'error') {
    return {
      kind: 'event',
      event: {
        type: 'error',
        code: typeof evt.code === 'string' ? evt.code : undefined,
        message:
          typeof evt.message === 'string' && evt.message.trim()
            ? evt.message
            : 'An error occurred while processing the request.',
      },
    };
  }

  return { kind: 'malformed' };
}

export interface ConsumeNdjsonOptions {
  signal?: AbortSignal;
  onEvent: (event: NdjsonStreamEvent) => void;
  defaultErrorMessage?: string;
  incompleteMessage?: string;
}

export type ConsumeNdjsonResult =
  | { ok: true }
  | { ok: false; aborted: true }
  | { ok: false; aborted: false; error: string; code?: string };

/**
 * Shared strict NDJSON stream consumer.
 * Handles split chunks, multiple events per read, LF/CRLF, final line without trailing newline,
 * malformed lines, unknown event types, duplicate completion events, events after completion,
 * server error events, missing completion events, network failures, and abort cancellation.
 */
export async function consumeNdjsonStream(
  response: Response,
  options: ConsumeNdjsonOptions
): Promise<ConsumeNdjsonResult> {
  const malformedMsg = 'Received malformed stream data from the server.';
  const incompleteMsg =
    options.incompleteMessage ||
    'The response was interrupted before finishing. Please try again.';
  const defaultErrMsg =
    options.defaultErrorMessage || 'An error occurred while processing the request.';

  let streamError: string | null = null;
  let streamErrorCode: string | undefined;
  let streamCompleted = false;

  const handleLine = (rawLine: string) => {
    if (streamError) return;
    const parsed = parseNdjsonEventLine(rawLine);
    if (parsed.kind === 'empty') return;
    if (parsed.kind === 'malformed') {
      streamError = malformedMsg;
      return;
    }

    const { event } = parsed;

    // Reject duplicate completion or any event arriving after completion
    if (streamCompleted) {
      streamError = malformedMsg;
      return;
    }

    if (event.type === 'error') {
      streamError = event.message || defaultErrMsg;
      streamErrorCode = event.code;
      return;
    }

    if (event.type === 'complete') {
      streamCompleted = true;
      options.onEvent(event);
      return;
    }

    options.onEvent(event);
  };

  const reader = response.body?.getReader();

  if (!reader) {
    let fullText: string;
    try {
      fullText = await response.text();
    } catch {
      if (options.signal?.aborted) {
        return { ok: false, aborted: true };
      }
      return { ok: false, aborted: false, error: incompleteMsg };
    }

    if (options.signal?.aborted) {
      return { ok: false, aborted: true };
    }

    for (const line of fullText.split(/\r?\n/)) {
      handleLine(line);
      if (streamError) break;
    }

    if (streamError) {
      return { ok: false, aborted: false, error: streamError, code: streamErrorCode };
    }
    if (!streamCompleted) {
      return { ok: false, aborted: false, error: incompleteMsg };
    }
    return { ok: true };
  }

  const decoder = new TextDecoder();
  let lineBuffer = '';

  try {
    while (true) {
      if (options.signal?.aborted) {
        await reader.cancel().catch(() => {});
        return { ok: false, aborted: true };
      }
      const { done, value } = await reader.read();
      if (done) break;
      const decoded = decoder.decode(value, { stream: true });
      lineBuffer += decoded;
      const parts = lineBuffer.split(/\r?\n/);
      lineBuffer = parts.pop() ?? '';
      for (const part of parts) {
        handleLine(part);
        if (streamError) break;
      }
      if (streamError) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
  } catch {
    if (options.signal?.aborted) {
      await reader.cancel().catch(() => {});
      return { ok: false, aborted: true };
    }
    return { ok: false, aborted: false, error: incompleteMsg };
  }

  if (options.signal?.aborted) {
    return { ok: false, aborted: true };
  }

  const trailing = decoder.decode();
  if (!streamError) {
    lineBuffer += trailing;
    if (lineBuffer.trim()) {
      handleLine(lineBuffer);
    }
  }

  if (streamError) {
    return { ok: false, aborted: false, error: streamError, code: streamErrorCode };
  }

  if (!streamCompleted) {
    return { ok: false, aborted: false, error: incompleteMsg };
  }

  return { ok: true };
}
