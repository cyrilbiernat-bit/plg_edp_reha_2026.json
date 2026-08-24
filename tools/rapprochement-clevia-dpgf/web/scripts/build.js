#!/usr/bin/env node
// Assemble les sources de web/src/ en un unique fichier HTML portable
// (web/dist/rapprochement_clevia_dpgf.html) -- le fichier à réellement
// ouvrir/distribuer. Sans dépendance, pour pouvoir reconstruire avec un
// simple `node`, sans installation.
'use strict';
const fs = require('fs');
const path = require('path');

const SRC_DIR = path.join(__dirname, '..', 'src');
const OUT_FILE = path.join(__dirname, '..', 'dist', 'rapprochement_clevia_dpgf.html');
const TEMPLATE = path.join(SRC_DIR, 'index.html');

const INCLUDE_RE = /^(\s*)<!--\s*BUILD:INCLUDE\s+(\S+)\s*-->\s*$/;

function build() {
  const template = fs.readFileSync(TEMPLATE, 'utf8');
  const lines = template.split('\n');
  const out = lines.map(line => {
    const m = line.match(INCLUDE_RE);
    if (!m) return line;
    const includePath = path.join(SRC_DIR, m[2]);
    return fs.readFileSync(includePath, 'utf8').replace(/\n$/, '');
  });
  const html = out.join('\n');
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, html, 'utf8');
  console.log('Built ' + path.relative(process.cwd(), OUT_FILE) + ' (' + (html.length / 1024 / 1024).toFixed(2) + ' MB)');
}

build();
