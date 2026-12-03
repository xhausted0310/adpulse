export interface PromptDefinition {
  name: string;
  version: number;
  system: string;
  /** Mustache-style `{{variable}}` placeholders. */
  template: string;
}
