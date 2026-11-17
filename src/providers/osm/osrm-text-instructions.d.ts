declare module 'osrm-text-instructions' {
  type Step = Record<string, unknown>;
  type Compiler = {
    compile(language: string, step: Step, options: { legCount: number; legIndex: number }): string;
  };
  export default function osrmTextInstructions(version: 'v5'): Compiler;
}
