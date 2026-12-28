export interface CursorRange {
  start: number;
  end: number;
}

export interface UserPresence extends Record<string, unknown> {
  name: string;
  color: string;
  status: "online" | "editing" | "reviewing";
  cursor?: CursorRange | null;
}

export interface ProviderLogEntry {
  id: number;
  time: string;
  event: string;
  detail: string;
  kind: "info" | "success" | "error";
}
