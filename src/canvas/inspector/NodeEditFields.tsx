import { useId, useState, type FormEvent } from 'react'
import { Button, Text, TextField } from '@radix-ui/themes'
import { connect, renameNode, setNodeText, type EditRefusal } from '@/domain/workflowEdit/ops'
import type { GraphNode } from '@/canvas/graph/workflowGraph'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'
import { CommitField } from '@/ui/CommitField'
import { problemTarget } from '@/problems/focusProblemField'

function AddEdge({ node, edit }: { node: GraphNode; edit: InspectorEditApi }) {
  const [target, setTarget] = useState('')
  const [refusal, setRefusal] = useState<EditRefusal | null>(null)
  const id = useId()
  const listId = `${id}-nodes`
  const messageId = `${id}-message`

  function submit(event: FormEvent): void {
    event.preventDefault()
    const result = edit.apply((s) => connect(s, node.index, target))
    setRefusal(result)
    if (result === null) setTarget('')
  }

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-1">
      <Text as="label" size="1" weight="medium" color="gray" htmlFor={id}>
        Add edge to
      </Text>
      <div className="flex gap-2">
        <TextField.Root
          id={id}
          className="min-w-0 flex-1"
          size="2"
          value={target}
          list={listId}
          placeholder="Node id"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={refusal !== null ? true : undefined}
          aria-describedby={refusal !== null ? messageId : undefined}
          onChange={(e) => {
            setTarget(e.target.value)
            setRefusal(null)
          }}
        />
        <Button type="submit" size="2" variant="soft">
          Add edge
        </Button>
      </div>
      <datalist id={listId}>
        {edit.nodeIds.map((nodeId) => (
          <option key={nodeId} value={nodeId} />
        ))}
      </datalist>
      {refusal !== null && (
        <Text id={messageId} size="1" color="red">
          {refusal.message}
        </Text>
      )}
    </form>
  )
}

/** A node's editable fields: its id, name and template, a form to connect it, and a delete button. */
export function NodeEditFields({
  node,
  edit,
  templateLabel,
}: {
  node: GraphNode
  edit: InspectorEditApi
  /** What the node's template is called: Task, Step or Template. */
  templateLabel: string
}) {
  const templatesId = useId()
  const entry = node.node
  const target = (member: string) =>
    edit.path === undefined ? undefined : problemTarget(edit.path, `/nodes/${node.index}${member}`)
  return (
    <div className="flex flex-col gap-3">
      <CommitField
        key={`node:${node.index}:id`}
        label="Node id"
        caption="id"
        value={node.id}
        inputProps={target('/id')}
        onCommit={(text) => edit.apply((s) => renameNode(s, node.index, text))}
      />
      <CommitField
        key={`node:${node.index}:name`}
        label="Node name"
        caption="name"
        value={typeof entry.name === 'string' ? entry.name : ''}
        inputProps={target('/name')}
        onCommit={(text) => edit.apply((s) => setNodeText(s, node.index, 'name', text))}
      />
      {node.kind === 'TASK' && (
        <>
          <CommitField
            key={`node:${node.index}:task_template_id`}
            label={templateLabel}
            caption="task_template_id"
            value={node.taskTemplateId ?? ''}
            listId={templatesId}
            inputProps={target('/task_template_id')}
            onCommit={(text) => edit.apply((s) => setNodeText(s, node.index, 'task_template_id', text))}
          />
          <datalist id={templatesId}>
            {edit.templateChoices.map((choice) => (
              <option key={`${choice.kind}:${choice.id}`} value={choice.id} />
            ))}
          </datalist>
        </>
      )}
      <AddEdge key={`node:${node.index}:add-edge`} node={node} edit={edit} />
      {!edit.hidden.has(`n${node.index}`) && (
        <div>
          <Button size="2" color="red" variant="soft" onClick={() => edit.remove('node', node.index)}>
            Delete node
          </Button>
        </div>
      )}
    </div>
  )
}
