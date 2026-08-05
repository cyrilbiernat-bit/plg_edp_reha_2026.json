#!/usr/bin/env node
// Assemble the editable sources in src/ into a single portable HTML file
// (dist/metre_cvc_plb.html) — the file to actually open/distribute.
// Kept dependency-free on purpose: this must run with a bare `node` install
// on a site laptop, no npm install required.
'use strict';
const fs = require('fs');
const path = require('path');

const SRC_DIR = path.join(__dirname, '..', 'src');
const OUT_FILE = path.join(__dirname, '..', 'dist', 'metre_cvc_plb.html');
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
