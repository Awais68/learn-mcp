import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  inviteMemberInput,
  listCompanyMembersInput,
  removeMemberInput,
  updateCompanySettingsInput,
} from "../src/db/company-tools.ts";
import { compareDesignsInput } from "../src/db/compare.ts";
import { createOrderInput } from "../src/db/create-order.ts";
import { describeSchemaInput } from "../src/db/schema.ts";
import { getSalesSummaryInput } from "../src/db/summary.ts";
import { listOrdersInput } from "../src/db/orders.ts";
import { answerBusinessQuestionInput } from "../src/db/questions.ts";

const blocked = new Set(["org_id", "orgId", "user_id", "userId"]);

function schemaPropertyNames(schema: unknown): string[] {
  if (typeof schema !== "object" || schema === null) return [];
  const record = schema as {
    shape?: Record<string, unknown>;
    element?: unknown;
    unwrap?: () => unknown;
  };
  const shape = record.shape;
  if (shape === undefined) {
    return record.element === undefined
      ? record.unwrap?.() === undefined
        ? []
        : schemaPropertyNames(record.unwrap())
      : schemaPropertyNames(record.element);
  }
  return Object.entries(shape).flatMap(([key, value]) => [key, ...schemaPropertyNames(value)]);
}

describe("tenant input schema guard", () => {
  it("keeps company and user identifiers out of every tool input", () => {
    const inputs = [
      answerBusinessQuestionInput,
      compareDesignsInput,
      createOrderInput,
      describeSchemaInput,
      getSalesSummaryInput,
      listCompanyMembersInput,
      listOrdersInput,
      inviteMemberInput,
      removeMemberInput,
      updateCompanySettingsInput,
    ];
    const keys = inputs.flatMap(schemaPropertyNames);
    expect(keys.filter((key) => blocked.has(key))).toEqual([]);
  });

  it("does not register resources or prompts until they carry tenant context", () => {
    const source = readFileSync("src/index.ts", "utf8") + readFileSync("src/tools/sales.ts", "utf8");
    expect(source).not.toMatch(/registerResource\s*\(/);
    expect(source).not.toMatch(/registerPrompt\s*\(/);
    expect(readFileSync("src/tools/sales.ts", "utf8")).not.toMatch(/\.tier\b|databaseBindingName/);
  });
});
