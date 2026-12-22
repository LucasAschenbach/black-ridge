import { createInterface } from "node:readline";
import { Environment } from "./environment.js";
import { names, buttons, version } from "./interface.js";
let env;
for await (const line of createInterface({ input: process.stdin })) {
  try {
    const { op, config, actions, state } = JSON.parse(line);
    let result;
    switch (op) {
      case "reset":
        env = new Environment(config);
        result = { ...env.result(), names, buttons, version };
        break;
      case "step":
        result = env.step(actions);
        break;
      case "save":
        result = env.save();
        break;
      case "restore":
        env = Environment.restore(state);
        result = env.result();
        break;
      default:
        throw Error("Unknown command");
    }
    console.log(JSON.stringify(result));
  } catch (e) {
    console.log(JSON.stringify({ error: e.message }));
  }
}
