import { expect, test } from "bun:test"

import config from "../.github/release-please-config.json"

interface WorkflowJob {
  permissions?: Record<string, string>
  steps: {
    if?: string
    uses?: string
    with?: { "subject-path"?: string }
  }[]
}

const workflow = Bun.YAML.parse(
  await Bun.file(new URL("../.github/workflows/ci.yml", import.meta.url)).text()
) as { jobs: Record<string, WorkflowJob> }

test("release tags are plain versions matching Obsidian's manifest convention", () => {
  expect(config["include-v-in-tag"]).toBe(false)
  expect(config["include-component-in-tag"]).toBe(false)
})

test("release assets are attested only when the workflow and build commits match", () => {
  const job = workflow.jobs["release-build"]
  expect(job?.permissions).toEqual({
    attestations: "write",
    contents: "read",
    "id-token": "write",
  })
  const attestation = job?.steps.find((step) => step.uses === "actions/attest@v4")
  expect(attestation?.if).toBe("github.sha == steps.release-ref.outputs.sha")
  expect(attestation?.with?.["subject-path"]?.trim().split("\n")).toEqual([
    "main.js",
    "manifest.json",
  ])
  expect(workflow.jobs.build?.permissions).toBeUndefined()
})

test("release-please updates the plugin manifest alongside package.json", () => {
  expect(config["release-type"]).toBe("node")
  expect(config.packages["."]["extra-files"]).toContainEqual({
    jsonpath: "$.version",
    path: "manifest.json",
    type: "json",
  })
})
