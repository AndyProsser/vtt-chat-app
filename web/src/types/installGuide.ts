/** One instruction; `command` is shown in a copyable block under the text, `notes` as a short list under that. */
export interface InstallStep {
  text: string;
  command?: string;
  notes?: readonly string[];
}

/** What to tell someone installing for one platform (or one Linux package format). */
export interface InstallGuide {
  id: string;
  label: string;
  /** One line: who this is for. */
  who: string;
  steps: InstallStep[];
}
