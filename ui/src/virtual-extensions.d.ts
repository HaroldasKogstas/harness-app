declare module 'virtual:harness-extensions' {
  const extensions: ReadonlyArray<{ name: string; server?: boolean; about?: { title: string; adds: string }; load(): Promise<unknown> }>;
  export default extensions;
}
