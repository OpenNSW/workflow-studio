import { Button, Text } from '@radix-ui/themes'
import { renameRegion } from '@/domain/workflowEdit/ops'
import { CommitField } from '@/ui/CommitField'
import { Section } from '@/canvas/inspectorParts'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'

/** A region or block the inspected node starts or is drawn in, with what the inspector offers for it. */
export interface NodeRegion {
  name: string
  tasks: number
  gateways: number
  collapsed: boolean
  onToggle: () => void
  /** A paired split/join region (the default), whose name can be edited, or any other block. */
  kind?: 'region' | 'block'
  /** What the entry gateway decides on. */
  decision?: string | null
  /** The titles of the members besides the entry, in file order; shown while the block is collapsed. */
  inside?: readonly string[]
  /** False when the inspected node is drawn in the box without starting it: its name isn't edited here. */
  starts?: boolean
}

/** How many members a collapsed block lists before saying how many more there are. */
const INSIDE_SHOWN = 8

/**
 * The inspector's section for the region or block a node starts or is drawn in: its counts and decision, what a collapsed
 * one holds, a paired region's name (editable where the node starts it), and the button that collapses or expands it.
 */
export function BlockDetails({
  region,
  nodeIndex,
  edit,
}: {
  region: NodeRegion
  nodeIndex: number
  edit?: InspectorEditApi
}) {
  return (
    <Section title={region.kind === 'block' ? 'Block' : 'Region'}>
      {region.kind === 'block' && <Text size="2">{region.name}</Text>}
      <Text size="2" color="gray">{`${region.tasks} ${region.tasks === 1 ? 'task' : 'tasks'} · ${region.gateways} ${
        region.gateways === 1 ? 'gateway' : 'gateways'
      }`}</Text>
      {region.decision && (
        <Text size="1" color="gray">
          {region.decision}
        </Text>
      )}
      {region.collapsed && region.inside !== undefined && region.inside.length > 0 && (
        <Text as="p" size="1" color="gray">
          {`Inside: ${region.inside.slice(0, INSIDE_SHOWN).join(', ')}${
            region.inside.length > INSIDE_SHOWN ? ` and ${region.inside.length - INSIDE_SHOWN} more` : ''
          }`}
        </Text>
      )}
      {edit && region.kind !== 'block' && region.starts !== false && (
        <CommitField
          key={`node:${nodeIndex}:region-name`}
          label="Region name"
          value={region.name}
          disabled={edit.regionsReadOnly}
          onCommit={(text) => edit.apply((s) => renameRegion(s, nodeIndex, text))}
        />
      )}
      <div>
        <Button size="2" variant="soft" onClick={region.onToggle}>
          {`${region.collapsed ? 'Expand' : 'Collapse'} ${region.kind === 'block' ? 'block' : 'region'}`}
        </Button>
      </div>
    </Section>
  )
}
