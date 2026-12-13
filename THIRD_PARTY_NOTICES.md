# Third-Party Notices

This project contains historical portions derived from [One API Hub](https://github.com/fxaxg/one-api-hub) by fxaxg. Those portions are used under the MIT License and retain the following notice.

## One API Hub

The MIT License (MIT)

Copyright (c) 2025 fxaxg

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

## Dubias and ModelTrace

The model authenticity tool uses browser modules and reference data distributed under the [MIT license](src/public/licenses/model-fingerprints.txt), copyright (c) 2026 xqy2006. The extension ships the notice in `licenses/model-fingerprints.txt`.

- [Dubias at dbd87fd](https://github.com/Ikaleio/dubias/tree/dbd87fdc57e20a7f4409e54f24009154968ee680) supplies the shared challenge generator, completion helpers, number features, detector codec, positional and shared rankers. The detector data comes from `data/shared_detector.bin`.
- [ModelTrace at 09a0ae5](https://github.com/xqy2006/ModelTrace/tree/09a0ae5009d943aa6cb5dd3c914b83b7e70826ac) supplies `static/fingerprint-core.js` as `modeltrace.js` and the reference data in `data/unified_bank.json`.

The browser sources are in `vendor/model-fingerprints`. The Dubias JavaScript files are copied from `shared/`. Its TypeScript files are converted with Node 24 `stripTypeScriptTypes` in transform mode, with explicit `.js` extensions on the relative imports of positional and throughput. Local adaptations share signed number parsing across the scorers, check stream completion and refusals, and validate detector tensors and ModelTrace scores. ModelTrace’s portable decoder is split into `portable-bank.js` to validate downloads before caching while keeping the scoring engine lazy. The module entry point and its declarations expose the subset used here. The extension bundles the scoring code. The first check downloads both public data files from the upstream default branches and caches them locally. Each file supplies its own model IDs.
