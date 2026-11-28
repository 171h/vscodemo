#!/usr/bin/env bash

set -euo pipefail
node --input-type=module - <<'NODE'
import { createHash } from 'node:crypto';
import { createReadStream, readdirSync, writeFileSync } from 'node:fs';
for (const entry of readdirSync('assets', { withFileTypes: true })) {
  if (!entry.isFile() || /\.sha(1|256)$/.test(entry.name)) {
    continue;
  }
  const file = 'assets/' + entry.name;
  const hashes = ['sha1', 'sha256'].map(name => [name, createHash(name)]);
  for await (const chunk of createReadStream(file)) {
    for (const [, digest] of hashes) {
      digest.update(chunk);
    }
  }
  for (const [name, digest] of hashes) {
    writeFileSync(file + '.' + name, digest.digest('hex') + '\n');
  }
}
NODE
