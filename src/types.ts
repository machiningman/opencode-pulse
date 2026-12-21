export type Status =
  | "working"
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
  model?: string;
  task: string;
  activity: string;
  status: Status;
  start: number;
  end?: number;
  children: Row[];
}
export interface Snapshot {
  connected: boolean;
  roots: Row[];
}
