# Closing reference

| File | Update when |
|---|---|
| ARCHITECTURE.md | How modules, entry points, stores or services connect changes |
| DATAFLOW.md | A model, store or integration changes |
| SECURITY.md | Auth, permissions, trust boundaries or secret handling change |
| UI.md | A token or shared component changes |
| UX.md | A screen or flow is added or changed |

Design docs are read by humans too. Diagrams show how parts connect; tables hold the details. Never repeat one in the other.
- Diagrams: ARCHITECTURE Overview (flowchart), DATAFLOW Models (erDiagram) and Flows (flowchart, plus a sequenceDiagram for a flow over 3 hops), SECURITY trust boundaries (flowchart) and auth (sequenceDiagram) once auth exists. Replace a template's example comment with the real diagram.
- Shapes: `([ ])` user or client, `[ ]` module, `[( )]` store, `{{ }}` external service. Node names match INDEX.md paths and table names.
- Max ~15 nodes; past that, split by subgraph or into a second diagram. Edge labels: 1 to 4 words.
- Quote labels that contain `( ) [ ] { } : ;` or `/`. Edit the changed nodes and edges in place; do not redraw a diagram.

Buildlog: `buildlogs/YYYY-MM-DD-<2 to 5 word slug>.md`, unique per day, 3 to 8 lines, no secrets or customer data (this folder is committed). Never list files or changes; git has them.

````md
# <Title>
Date: YYYY-MM-DD · Phase: NN

## Why
<problem or requirement>

## Gotchas
<not obvious from the diff; omit if none>
````
