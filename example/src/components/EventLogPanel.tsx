import type { ProviderLogEntry } from "../types";

interface EventLogPanelProps {
  logs: ProviderLogEntry[];
  onClear: () => void;
}

export function EventLogPanel({ logs, onClear }: EventLogPanelProps) {
  return (
    <section className="card glass">
      <div className="card-header">
        <h2>ConvexProvider Events (ObservableV2)</h2>
        <button onClick={onClear} className="btn-secondary btn-xs">
          Clear ({logs.length})
        </button>
      </div>
      <div className="event-log">
        {logs.map((entry) => (
          <div key={entry.id} className={`log-row log-${entry.kind}`}>
            <span className="log-time">{entry.time}</span>
            <span className="log-event">{entry.event}</span>
            <span className="log-detail">{entry.detail}</span>
          </div>
        ))}
        {logs.length === 0 && <p className="empty">No provider events captured yet</p>}
      </div>
    </section>
  );
}
