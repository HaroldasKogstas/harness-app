type Raw = Readonly<Record<string, unknown>>;

export type Retry = { cause: number | 'network' | 'silence' | 'limit' | null; attempt: number | null; most: number | null };

const record = (value: unknown): Raw => (value !== null && typeof value === 'object' ? (value as Raw) : {});
const num = (value: unknown): number | null => (typeof value === 'number' ? value : null);

const causes: Readonly<Record<string, string>> = {
  network: 'No connection to Claude',
  silence: 'Claude does not answer',
  limit: 'The usage limit is reached',
  401: 'The sign-in did not work',
  429: 'Claude takes no more requests for a moment',
  529: 'Claude is overloaded',
};

export function retryOf(line: object): Retry {
  const raw = record(line);
  const error = record(raw.error);
  const status = num(raw.error_status) ?? num(error.status);
  const silent = raw.no_response != null || error.noResponse != null;
  const network = raw.error_status === null || error.connection != null || error.isNetworkDown === true;
  return { cause: raw.usage_limit != null ? 'limit' : (status ?? (silent ? 'silence' : network ? 'network' : null)), attempt: num(raw.attempt) ?? num(raw.retryAttempt), most: num(raw.max_retries) ?? num(raw.maxRetries) };
}

export function retryText({ cause, attempt, most }: Retry): string {
  const words = causes[String(cause)] ?? (typeof cause === 'number' && cause >= 500 ? 'The server of Claude had an error' : 'The API had an error');
  return `${words} · try ${attempt ?? '?'} of ${most ?? '?'}`;
}
