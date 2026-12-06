/** The deploy's commit (vite.config.ts); ties cached data to the code that wrote it. */
declare const __BUILD_ID__: string;

/** Where the miniapp frames' scripts are (client/build/miniappFrames.ts). */
declare module 'virtual:miniapp-frames' {
  const frames: { runtime: string; apps: Record<string, string> };
  export default frames;
}
