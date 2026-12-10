// Orca stand-in for `@getpaseo/plugin`: the RPC and settings contracts Paseo
// Progress declares in shared/. Written for Orca to match the behavior of
// Paseo's plugin SDK 0.14, which upstream was built against.
import type { input as ZodInput, output as ZodOutput, ZodType } from "zod";

export interface PluginRpcContract<InputSchema extends ZodType = ZodType, OutputSchema extends ZodType = ZodType> {
  name: string;
  input: InputSchema;
  output: OutputSchema;
}
// SDK stand-in surface (#309): `RpcOutput` is used in-repo
// (client/dashboard-query.ts); `RpcInput` is its symmetric sibling from the
// Paseo SDK this file stands in for and currently has no in-repo caller.
// Retained and labelled rather than deleted on scan evidence alone — it is
// part of the named `@getpaseo/plugin` package surface this adapter mirrors.
export type RpcInput<Contract extends PluginRpcContract> = ZodOutput<Contract["input"]>;
export type RpcOutput<Contract extends PluginRpcContract> = ZodInput<Contract["output"]>;

const RPC_NAME = /^[a-z][a-z0-9._-]*$/;

export function defineRpc<InputSchema extends ZodType, OutputSchema extends ZodType>(
  definition: PluginRpcContract<InputSchema, OutputSchema>,
): PluginRpcContract<InputSchema, OutputSchema> {
  const name = definition.name.trim();
  if (!RPC_NAME.test(name)) throw new Error(`Invalid plugin RPC method: ${definition.name}`);
  return { ...definition, name };
}

export async function callPluginRpc<InputSchema extends ZodType, OutputSchema extends ZodType>(
  contract: PluginRpcContract<InputSchema, OutputSchema>,
  invoke: (method: string, input: unknown) => Promise<unknown>,
  input: ZodInput<InputSchema>,
): Promise<ZodOutput<OutputSchema>> {
  const parsed = await contract.input.parseAsync(input);
  return contract.output.parseAsync(await invoke(contract.name, parsed)) as Promise<ZodOutput<OutputSchema>>;
}

export interface SettingsDefinition<Schema extends ZodType = ZodType> {
  id: string;
  scope: "host";
  version: number;
  schema: Schema;
  migrate?: (values: unknown, fromVersion: number) => unknown | Promise<unknown>;
}

export function defineSettings<Schema extends ZodType>(definition: SettingsDefinition<Schema>): SettingsDefinition<Schema> {
  if (!/^[a-z][a-z0-9_-]*$/.test(definition.id)) throw new Error("Invalid settings ID");
  if (definition.scope !== "host") throw new Error("Only host-scoped settings are supported");
  if (!Number.isSafeInteger(definition.version) || definition.version < 1) throw new Error("Invalid settings version");
  return definition;
}
