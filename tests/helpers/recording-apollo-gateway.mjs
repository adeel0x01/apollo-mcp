function cloneJson(value) {
  return value === undefined ? undefined : structuredClone(value);
}

/**
 * Deterministic ApolloGateway fake. It never imports or calls fetch: every
 * response must be queued explicitly before a request is dispatched.
 */
export class RecordingApolloGateway {
  #queue = [];
  #nextRequestId = 1;

  constructor(responses = []) {
    responses.forEach((response) => this.enqueue(response));
  }

  requests = [];
  aborts = [];

  get transcript() {
    return this.requests.map(({ signal: _signal, ...request }) => cloneJson(request));
  }

  get pendingResponses() {
    return this.#queue.length;
  }

  enqueue(value) {
    this.#queue.push({ kind: 'resolve', value });
    return this;
  }

  enqueueError(error) {
    this.#queue.push({ kind: 'reject', value: error });
    return this;
  }

  async #dispatch(method, path, body, query, options = {}) {
    const request = {
      requestId: this.#nextRequestId++,
      method,
      path,
      ...(query === undefined ? {} : { query: cloneJson(query) }),
      ...(body === undefined ? {} : { body: cloneJson(body) }),
      signal: options.signal,
      abortedAtDispatch: options.signal?.aborted ?? false,
      aborted: options.signal?.aborted ?? false,
    };
    this.requests.push(request);

    const observeAbort = () => {
      request.aborted = true;
      this.aborts.push({ requestId: request.requestId, method, path });
    };
    if (options.signal?.aborted) observeAbort();
    else options.signal?.addEventListener('abort', observeAbort, { once: true });

    const queued = this.#queue.shift();
    if (!queued) {
      throw new Error(`RecordingApolloGateway has no queued response for ${method} ${path}`);
    }

    try {
      if (queued.kind === 'reject') throw queued.value;
      const value =
        typeof queued.value === 'function' ? await queued.value(request) : queued.value;
      return cloneJson(value);
    } finally {
      options.signal?.removeEventListener('abort', observeAbort);
    }
  }

  get(path, query, options) {
    return this.#dispatch('GET', path, undefined, query, options);
  }

  post(path, body, options) {
    return this.#dispatch('POST', path, body, undefined, options);
  }

  patch(path, body, options) {
    return this.#dispatch('PATCH', path, body, undefined, options);
  }

  put(path, body, options) {
    return this.#dispatch('PUT', path, body, undefined, options);
  }

  assertExhausted() {
    if (this.#queue.length !== 0) {
      throw new Error(`${this.#queue.length} queued Apollo response(s) were not consumed`);
    }
  }
}
