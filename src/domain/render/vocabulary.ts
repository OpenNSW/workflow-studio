/** The projectors core registers. A host may add others. */
export const CORE_PROJECTORS = ['FORM', 'MARKDOWN', 'RAW', 'PAYMENT'] as const

/** The task states a render config's `states` and `visibleWhen.states` name (docs/domain.md §3.2). */
export const TASK_STATES = [
  'STARTING',
  'STARTING_STEP',
  'PENDING_USER',
  'QUEUED_EXTERNALLY',
  'PENDING_PAYMENT',
  'DISPATCHED',
  'NOTIFIED',
  'ADVANCING',
  'COMPLETED',
  'CANCELLED',
  'ON_HOLD',
] as const

/** The `element` values of a section handle that the portal places. Any other text is allowed. */
export const HANDLE_ELEMENTS = ['primary_action', 'secondary_action', 'draft_action'] as const
