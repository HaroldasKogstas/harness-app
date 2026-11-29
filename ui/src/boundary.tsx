import { Component, type ReactNode } from 'react';

type Update = { error?: string };

export class DataError extends Error {
  readonly watch: (listener: (update: Update) => void) => () => void;

  constructor(message: string, watch: (listener: (update: Update) => void) => () => void) {
    super(message);
    this.watch = watch;
  }
}

export class Boundary extends Component<{ fallback(error: Error, retry: () => void): ReactNode; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  private stop: (() => void) | null = null;

  static getDerivedStateFromError(error: unknown): { error: Error } {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown): void {
    this.stop?.();
    this.stop = error instanceof DataError ? error.watch((update) => update.error === undefined && this.retry()) : null;
  }

  componentWillUnmount(): void {
    this.stop?.();
  }

  retry = (): void => {
    this.stop?.();
    this.stop = null;
    this.setState({ error: null });
  };

  render(): ReactNode {
    return this.state.error === null ? this.props.children : this.props.fallback(this.state.error, this.retry);
  }
}

export function RegionError({ name, error, retry, className = '' }: { name: string; error: Error; retry(): void; className?: string }) {
  return (
    <div role="alert" className={`pane no-drag flex min-w-0 flex-1 gap-2 text-[12.5px] ${className}`}>
      <p className="min-w-0 text-red">
        The {name} has an error: {error.message}
      </p>
      <div className="flex flex-none gap-2">
        <button type="button" onClick={retry} className="btn btn-secondary">
          Try again
        </button>
        <button type="button" onClick={() => location.reload()} className="btn btn-secondary">
          Reload window
        </button>
      </div>
    </div>
  );
}

export function Region({ name, className = 'flex-col items-start p-3', children }: { name: string; className?: string; children: ReactNode }) {
  return <Boundary fallback={(error, retry) => <RegionError name={name} error={error} retry={retry} className={className} />}>{children}</Boundary>;
}
