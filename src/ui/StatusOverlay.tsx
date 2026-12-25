export interface StatusView {
  tone: 'info' | 'error'
  title: string
  detail?: string
  hint?: string
  /** Shows the indeterminate scan bar for in-progress states. */
  busy?: boolean
  action?: { label: string; onClick: () => void }
}

/**
 * Covers the stage whenever the camera is not streaming: permission prompts,
 * denials, missing devices and detector loading all land here.
 */
export function StatusOverlay({ view }: { view: StatusView }) {
  return (
    <div className={`status-overlay tone-${view.tone}`}>
      <div className="status-card">
        <div className="status-badge">{view.tone === 'error' ? 'FAULT' : 'SYSTEM'}</div>
        <h2 className="status-title">{view.title}</h2>
        {view.detail && <p className="status-detail">{view.detail}</p>}
        {view.busy && (
          <div className="status-progress" role="progressbar" aria-label="Working">
            <span />
          </div>
        )}
        {view.hint && <p className="status-hint">{view.hint}</p>}
        {view.action && (
          <button type="button" className="button" onClick={view.action.onClick}>
            {view.action.label}
          </button>
        )}
      </div>
    </div>
  )
}
