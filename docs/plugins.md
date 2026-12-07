# Plugin descriptors

A step template's `task_type` names a plugin that a host registered (`docs/domain.md` §6). Core has no machine-readable description of a plugin, so the studio reads one from a **descriptor**: a JSON file that names the task type, says whether the step runs at once or waits, and lists the fields of `plugin_properties`, the inputs the step reserves and what it writes.

The studio ships descriptors for core's ten generic plugins (`src/domain/plugins/builtin/*.json`). A workspace adds its own in `plugins/<TASK_TYPE>.json` at the workspace root. Both go through the same reader and work the same way. A workspace descriptor replaces a built-in one with the same task type. The studio only reads `plugins/`; it never writes there, and a bundle can't be named `plugins`.

A step whose `task_type` has no descriptor is **opaque**: its `plugin_properties` is shown as raw JSON and nothing is checked.

## Writing one

```json
{
  "schema": "workflow-studio/plugin@1.0",
  "taskType": "MY_API_CALL",
  "title": "My API call",
  "description": "Calls my service.",
  "source": "host/internal/tasks/my_api_call.go",
  "mode": "sync",
  "states": ["QUEUED_EXTERNALLY"],
  "outputNamespace": "optional",
  "propertiesInvalid": "parks",
  "properties": {
    "type": "object",
    "required": ["service_id"],
    "properties": {
      "service_id": { "type": "string", "minLength": 1, "x-prefill": "tnsw" },
      "method": { "type": "string", "default": "POST" }
    }
  },
  "inputs": [{ "name": "payload", "description": "The request body.", "required": false }],
  "outputs": [{ "name": "response", "description": "The response." }]
}
```

The file name is the task type plus `.json`, case-sensitive, and must equal `taskType`.

### Top-level members

| Member              | Meaning                                                                                              | If missing or wrong type                         | Unknown value                     |
| ------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------- |
| `schema`            | `workflow-studio/plugin@<major>[.<minor>]`                                                           | `unknown_schema_version` (file skipped)          |                                   |
| `taskType`          | The `task_type` value; non-empty string. Must equal the file's base name.                            | `invalid_descriptor`; a name mismatch is skipped |                                   |
| `title`, `source`   | Non-empty strings. `source` says where the plugin is implemented.                                    | `invalid_descriptor`                             |                                   |
| `description`       | String, empty when absent                                                                            | `invalid_descriptor` if not a string             |                                   |
| `mode`              | `sync` (the step finishes at once) or `suspends` (it waits for a completion)                         | `invalid_descriptor`                             | Warning; read as unknown          |
| `states`            | The task states the step can set (`docs/domain.md` §3.2)                                             | `invalid_descriptor` if not a string array       |                                   |
| `outputNamespace`   | `required`, `optional` or `unused`: whether the step template needs an `output_namespace`            | `invalid_descriptor`                             | Warning; read as not checked      |
| `propertiesInvalid` | `parks` (the host parks the step on bad `plugin_properties`) or `ignored`; `parks` when absent       | `invalid_descriptor`                             | Warning; read as `parks`          |
| `properties`        | A schema for `plugin_properties` (below); its `type`, if given, is `object`                          | `invalid_descriptor`                             |                                   |
| `inputs`            | `[{ name, description?, required? }]`: the inputs the step reads from its node's `input_mapping`     | `invalid_descriptor`                             | Unknown members: warning          |
| `outputs`           | `[{ name, description? }]`; `name` is relative to `data[output_namespace]`, `""` for the whole value | `invalid_descriptor`                             | Unknown members: warning          |
| anything else       |                                                                                                      |                                                  | Warning `unknown_member`; ignored |

### The property schema

A subset of JSON Schema, read by the studio's own checker. Every keyword below is valid from format 1.0.

| Keyword                | Value                                                                                    | Check                                                                            |
| ---------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `type`                 | `object` `string` `boolean` `number` `integer` `array`                                   | `wrong_type`. `null` matches nothing. Leave `type` out for "any".                |
| `properties`           | An object of schemas                                                                     | Members are checked in declaration order                                         |
| `required`             | String array                                                                             | `missing_required`                                                               |
| `x-requiredWhen`       | `{ "input": "<name>", "mapped": true \| false }` on a member                             | `missing_required_when`: see below                                               |
| `items`                | One schema                                                                               | Applied to each element                                                          |
| `additionalProperties` | A schema, or `true`                                                                      | Applied to members not in `properties`                                           |
| `enum`                 | A non-empty array                                                                        | `not_in_enum`                                                                    |
| `minLength`            | Integer ≥ 0, on a `string` schema                                                        | `too_short`                                                                      |
| `minItems`             | Integer ≥ 0, on an `array` schema                                                        | `too_few_items`                                                                  |
| `title`, `description` | String                                                                                   | Display only                                                                     |
| `default`              | Any JSON value                                                                           | None. The value the plugin uses when the member is absent. Shown, never written. |
| `x-prefill`            | Any JSON value                                                                           | None. The value a new step starts with.                                          |
| `x-ref`                | `{ "kind": <artifact kind>, "bundle"?: "<literal>" \| "${field}" }` on a `string` schema | None. It feeds the reference index.                                              |

`minLength: 1` catches `""` but not a whitespace-only value, which most of core rejects after trimming.

`required` means presence. A required string should also carry `minLength: 1`, and a required array `minItems: 1`.

`default` and `x-prefill` differ on purpose. `default` describes what the plugin does when a member is absent, so the studio never writes it. `x-prefill` is a convention a descriptor author chooses; the studio writes it into a new step only. The built-ins prefill a field only when one value covers at least 90% of the steps that set it in the released artifacts.

`x-ref` makes a string a link to another artifact. `bundle` names the bundle that holds the target: a literal, or `${field}` for the value of a member of the nearest enclosing object. Without `bundle` the target is in the step's own bundle. A link whose bundle can't be read is dangling. A `${field}` link follows the value of that member, so write it on the member that holds the id and put the bundle member beside it.

`x-requiredWhen` says a member is required depending on the node's inputs: `{ "input": "replyToken", "mapped": false }` means "required unless the node maps `replyToken`". It is evaluated only when the caller gives the node's inputs. An input mapped only by `?` or `?!` keys is **maybe** present, so the condition _can_ hold in both directions; the problem then has `certain: false`. An input mapped by a plain key, or not mapped at all, gives `certain: true`.

Anything else, including `pattern`, `additionalProperties: false`, `type: [...]` and `minLength` on a non-string schema, gives the warning `unsupported_keyword` and is ignored.

### Gaps

A descriptor can't express a rule that depends on several fields or on values. For example NOTIFICATION needs a body or an HTML body depending on its channel, from the properties or from the inputs; its description says so, and the studio doesn't check it.

## Versioning

- **Known version.** The studio knows format 1.0.
- **Major.** A file with a newer major than the studio knows is refused (`unknown_schema_version`). A studio keeps reading every older major it shipped with, so releasing format 2.0 doesn't break files written for 1.x. Today the only major is 1, so anything else is refused. A missing minor reads as `.0`.
- **"Since" minors.** Every top-level member, keyword, member of `x-ref` and `x-requiredWhen`, and enum value of `mode`, `outputNamespace`, `propertiesInvalid` and `x-ref.kind` has a _since_ minor. All are 1.0 today. The studio keeps them in one table, `SINCE` in `src/domain/plugins/since.ts`.
- **The since rule.** An item is honoured only when the file declares at least its since minor. Otherwise it is treated exactly like an unknown item: a warning (`unknown_member`, `unknown_value` or `unsupported_keyword`) and the fallback in the tables above. A newer studio that learns `pattern` in 1.1 still ignores it, with a warning, in a `@1.0` file.
- **Newer minor.** A file that declares a minor newer than the studio's loads with the warning `newer_minor`: items newer than the studio's are not checked.
- **Bumps.** A new keyword, member or enum value is a minor bump, and a descriptor that uses it declares that minor. A change in meaning is a major bump.
- **Rule for additions.** Anything added in a minor must, when an older studio ignores it, make that studio check _less_, never more. A keyword that adds a constraint qualifies. A keyword that relaxes `required` doesn't, and needs a major bump.
- **Whole-keyword drop.** An `x-ref` or `x-requiredWhen` with an unknown or not-yet-honoured member is dropped whole, with a warning. Keeping its known members could leave a stricter condition or a different link than the author wrote.
- **The deliberate exception.** An unknown `propertiesInvalid` value reads as `parks`, the stricter reading. Treating it as `ignored` would hide real configuration errors.
- **Result.** An `@1.0` file checks the same in every `@1.x` studio.

## Checking a descriptor

Open the workspace, choose the Plugins tab and press "Reload descriptors". The "Load problems" list shows a file the studio skipped, with the reason and line; the entry's warnings show what it ignored. Only `src/domain/plugins/builtin.ts` uses a Vite feature, so a command-line check can later import `src/domain/plugins/descriptor.ts` and read files itself.

## Built-in descriptors

The ten built-ins are written from core's Go code and cite each file in `source`: the config structs, what each refuses, the state it sets and what it writes. A host registers more plugins than these; each needs a descriptor in the workspace.
