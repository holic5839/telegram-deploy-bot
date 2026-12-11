import { test } from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "stream";
import { readRawBody } from "../lib/http.js";

test("readRawBody returns the exact bytes", async () => {
  const req = new PassThrough();
  const p = readRawBody(req);
  req.write('{"a": 1,');
  req.end('\n "b": 2}');
  assert.equal((await p).toString(), '{"a": 1,\n "b": 2}');
});
