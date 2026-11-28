import { run } from "../broker/engine.js";
import { dispatch } from "../mcp/dispatcher.js";
import { createNativeAdapter } from "../native/adapter.js";

export const compose = [run, dispatch, createNativeAdapter];
