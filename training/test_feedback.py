"""Check both recurrent architectures against the browser implementation."""

import json
from pathlib import Path
import subprocess
import tempfile
import unittest
import torch as t
from train import Policy


class Feedback(unittest.TestCase):
    def test_browser(self):
        spec = json.loads(
            subprocess.check_output(
                [
                    "node",
                    "--input-type=module",
                    "-e",
                    """
import {names,buttons} from "./training/interface.js";
import {feedbackNames,feedbackVersion} from "./training/feedback.js";
console.log(JSON.stringify({version:feedbackVersion,names:[...names,...feedbackNames],buttons}));
""",
                ]
            )
        )
        for arch in ["GRU", "LSTM"]:
            with self.subTest(arch=arch), tempfile.TemporaryDirectory() as directory:
                d = Path(directory)
                model = Policy(len(spec["names"]), 32, 17, architecture=arch)
                x = t.randn(1, 128, len(spec["names"]))
                weights = {k: v.tolist() for k, v in model.state_dict().items()}
                (d / "model.json").write_text(
                    json.dumps(
                        dict(schema=spec, architecture=arch, weights=weights, hidden=32)
                    )
                )
                (d / "probe.json").write_text(
                    json.dumps([x[0].tolist(), model(x)[0].detach().tolist()])
                )
                subprocess.run(["node", "training/parity.mjs", d], check=True)
                subprocess.run(
                    [
                        "node",
                        "--input-type=module",
                        "-e",
                        """
import {readFileSync} from "node:fs";
import {Environment} from "./training/environment.js";
const env=new Environment({seats:[0,1],scenario:"behind"},JSON.parse(readFileSync(process.argv[1])));
const [victim, attacker]=env.sim.actors;
victim.protectedUntil=0;
env.sim.hurt(attacker,victim,25);
env.step();
const x=env.controllers.get(0).obs.x;
if(x[48]<=0 || x[51]>-0.9 || x[25])throw Error("Missing rear hit or attacker visible");
if(!env.controllers.get(1).obs.x[52])throw Error("Shooter missed hit marker");
for(let i=0;i<30;i++)env.step();
if(env.controllers.get(0).obs.x.length!==54)throw Error("Wrong observation width");
""",
                        d / "model.json",
                    ],
                    check=True,
                )
