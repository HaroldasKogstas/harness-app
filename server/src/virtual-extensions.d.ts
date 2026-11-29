declare module 'virtual:harness-extensions' {
  const extensions: ReadonlyArray<{ name: string; load(): Promise<unknown> }>;
  export default extensions;
}
