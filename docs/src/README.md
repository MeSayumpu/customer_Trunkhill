# Sources of the UR Summary and User Manual

`build/` writes the Word files in `docs/` (content lives in `ur.mjs` and `manual.mjs`); `shots/` takes the screenshots
from a local dev server with a headless Chrome.

1. `cd build && npm init -y && npm i docx@9 image-size@1 sharp pdfjs-dist@4`
2. Start the local site (`npm run dev`, check the port in `shots/cdp.mjs`) and a headless Chrome with
   `--remote-debugging-port=9333`.
3. In `shots/`: `node --env-file=../../../.env.local names.cjs` (list of guest names to mask, stays local),
   `login.mjs`, then `admin-shots.mjs`, `cust-a.mjs`, `cust-b.mjs`, `cust-c.mjs`, `admin-new.mjs`.
   `cust-b.mjs` and `admin-new.mjs` each create one sample booking in the local database.
4. In `build/`: `node prep-images.cjs`, `node ur.mjs`, `node manual.mjs`, then
   `powershell -File topdf.ps1 -Docx <full path to the .docx>` for the table of contents and the PDF (needs Word).

`node_modules`, `img/`, `out/` and `names.json` are not kept here.
