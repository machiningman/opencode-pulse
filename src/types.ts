export type Status =
  | "working"
  | "background"
  | "delegating"
  | "input"
  | "retrying"
  | "compacting"
  | "finished"
  | "failed"
  | "interrupted"
  | "unknown";
export interface Row {
  id: string;
  name: string;
  workspace?: string;
  directory?: string;
  model?: string;
  task: string;
  activity: string;
  background?: { name: string; start: number }[];
  status: Status;
  start: number;
  end?: number;
  idle?: number;
  children: Row[];
}
export interface Snapshot {
  connected: boolean;
  roots: Row[];
}
