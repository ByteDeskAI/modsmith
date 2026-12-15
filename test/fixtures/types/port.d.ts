// Written by Claude Code 9.9.9.
// A stand-in for Claude Code 2.1.345's mod types, written for modsmith's tests.
// It keeps the real file's layout where the lookup used to miss names: a
// `global` block nested two spaces into `declare module 'claude-code'`,
// unexported two-space types (one a union), an empty `EngineInterface` that
// extends `CoreEngineInterface`, a long `RenderPropsOf`, and a sibling
// `declare module 'claude-code/testing'`.
declare module 'claude-code' {
  export interface CoreEngineInterface {
      ui: {
          /** Opens a pane. */
          open: (pane: PaneOpenArgs) => Promise<UiOpenResult>;
          toast: (text: string) => void;
      };
  }

  export interface EngineInterface extends CoreEngineInterface {
  }

  type PaneOpenArgs = { key: string };
  type UiOpenResult = { isOpen: boolean };

  /**
   * What `$.mcp.connect` resolves to: the server connected, or why not.
   */
  type McpConnectResult = {
      /**
       * True: the server is connected.
       */
      isConnected: true;
      /**
       * The name /mcp lists it under: usually `plugin:<plugin>:<server>`.
       */
      server: string;
  } | {
      /**
       * False: the server is not connected.
       */
      isConnected: false;
      reason: 'unlisted' | 'failed';
  };

  /** The props each render hook is handed. */
  export type RenderPropsOf = {
      /**
       * The dialog the AskUserQuestion tool opens.
       */
      AskUserQuestion: {
          tool: string;
          q01: string;
          q02: string;
          q03: string;
          q04: string;
          q05: string;
          q06: string;
          q07: string;
          q08: string;
          q09: string;
          q10: string;
          q11: string;
          q12: string;
          q13: string;
          q14: string;
          q15: string;
          q16: string;
          q17: string;
          q18: string;
          q19: string;
          q20: string;
          q21: string;
          q22: string;
          q23: string;
          q24: string;
          q25: string;
          q26: string;
          q27: string;
          q28: string;
          q29: string;
          q30: string;
          q31: string;
          q32: string;
          q33: string;
          q34: string;
          q35: string;
      };
      /**
       * A pane's own props.
       */
      Pane: {
          /** The columns the body has. */
          bodyColumns: number;
          /** Where the pane is drawn. */
          placement: 'dock' | 'full';
      };
  };

  /**
   * The globals of a hooks module's environment: these and no others (no DOM,
   * no Node). Neither has timers (a hooks module waits on `$.clock`).
   */
  global {
    /** A deep copy. */
    function structuredClone<T>(value: T): T
    var crypto: {
      randomUUID(): string
    }
    var performance: { now(): number }
  }
}

declare module 'claude-code/testing' {
  import type { On } from 'claude-code';

  /** The world beneath the plugins, mocked noun by noun. */
  export type Mock = {
      /** Answers `$.clock` from a clock in memory. */
      clock: (on: On) => MockClock;
  };

  /** The mocks. */
  export const mock: Mock;

  /** The clock `mock.clock` hands back. */
  export type MockClock = {
      /** What `$.clock.now()` resolves beneath the plugins. */
      now: () => number;
  };
}
