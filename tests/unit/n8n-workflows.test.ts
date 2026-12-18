import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The Render image loads only the node types in NODES_INCLUDE to fit in 512 MB.
// A workflow using a node type missing from that list would fail to activate
// in production only, so keep the two in sync.
const root = join(__dirname, "..", "..");
const workflowsDir = join(root, "n8n", "workflows");

function workflowNodeTypes(): Set<string> {
  const types = new Set<string>();
  for (const file of readdirSync(workflowsDir).filter((f) => f.endsWith(".json"))) {
    const wf = JSON.parse(readFileSync(join(workflowsDir, file), "utf8")) as {
      nodes: { type: string }[];
    };
    for (const node of wf.nodes) types.add(node.type);
  }
  return types;
}

function renderNodesInclude(): string[] {
  const yaml = readFileSync(join(root, "render.yaml"), "utf8");
  const match = yaml.match(/key: NODES_INCLUDE\s+value: '([^']+)'/);
  if (!match) throw new Error("NODES_INCLUDE not found in render.yaml");
  return JSON.parse(match[1]) as string[];
}

describe("render.yaml NODES_INCLUDE", () => {
  it("lists every node type the exported workflows use", () => {
    const included = new Set(renderNodesInclude());
    const missing = [...workflowNodeTypes()].filter((t) => !included.has(t));
    expect(missing).toEqual([]);
  });
});
