declare module 'virtual:harness-extensions' {
  const extensions: ReadonlyArray<{ name: string; server?: boolean; load(): Promise<unknown> }>;
  export default extensions;
}
