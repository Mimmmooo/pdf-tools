# Third-party notices

PDF Studio is released under the [MIT License](LICENSE). It includes or is built with the open-source software below. Each project keeps its own copyright and license.

## Shipped inside the app

| Project | What PDF Studio uses it for | License |
|---|---|---|
| [LibreOffice](https://www.libreoffice.org/) | Converting Word, PowerPoint, Excel and other documents to and from PDF | [MPL-2.0](https://www.mozilla.org/MPL/2.0/) (with parts under other open-source licenses) |
| [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`) | Showing PDF pages, text and search | [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | Editing pages, annotations, stamps and new PDFs | MIT |
| [JSZip](https://github.com/Stuk/jszip) | Page colour of Word files made from PDFs, and the basic Word and Excel conversions | MIT (dual-licensed MIT or GPL-3.0; used under MIT) |
| [Tesseract.js](https://github.com/naptha/tesseract.js) and [Tesseract](https://github.com/tesseract-ocr/tesseract) | Reading the text of scanned pages | [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) |
| [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) | The Bangla and English data for reading scanned pages | [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) |
| [MathJax](https://github.com/mathjax/MathJax-src) (`mathjax-full`) | Drawing equations | [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) |
| [Tauri](https://tauri.app/) and its dialog, log, updater and single-instance plugins | The desktop app window, file dialogs, logging, app updates and opening PDFs in the running app | MIT or Apache-2.0 |
| [React](https://react.dev/) and React DOM | The interface | MIT |
| [Radix UI](https://www.radix-ui.com/) primitives | Dialogs, menus and tooltips | MIT |
| [Lucide](https://lucide.dev/) (`lucide-react`) | Icons | ISC |
| [Zustand](https://github.com/pmndrs/zustand) | App state | MIT |
| [clsx](https://github.com/lukeed/clsx), [class-variance-authority](https://github.com/joe-bell/cva), [tailwind-merge](https://github.com/dcastil/tailwind-merge) | Styling helpers | MIT |
| [log](https://github.com/rust-lang/log) (Rust) | Logging | MIT or Apache-2.0 |
| [@pdf-lib/fontkit](https://github.com/Hopding/fontkit) | Embedding fonts into saved PDFs and shaping Bangla text | MIT |
| [regenerator-runtime](https://github.com/facebook/regenerator/tree/main/packages/runtime) | A helper fontkit needs to shape Bangla text | MIT |
| [ttf-parser](https://github.com/harfbuzz/ttf-parser) (Rust) | Reading the names and styles of installed fonts | MIT or Apache-2.0 |
| [reqwest](https://github.com/seanmonstar/reqwest) (Rust) | Downloading updates | MIT or Apache-2.0 |
| [rustls](https://github.com/rustls/rustls) (Rust) | Secure connections for updates | Apache-2.0, ISC or MIT |
| [minisign-verify](https://github.com/jedisct1/rust-minisign-verify) (Rust) | Checking the signature of updates | MIT |
| [flate2](https://github.com/rust-lang/flate2-rs) (Rust) | Reading the dictionary | MIT or Apache-2.0 |
| [sha2](https://github.com/RustCrypto/hashes) (Rust) | Checking the LibreOffice download | MIT or Apache-2.0 |
| [msi](https://github.com/mdsteele/rust-msi) and [cab](https://github.com/mdsteele/rust-cab) (Rust, Windows only) | Adding LibreOffice on Windows | MIT |
| [objc2](https://github.com/madsmtm/objc2) (Rust) | Changing the Dock icon | MIT (some parts Zlib or Apache-2.0) |
| [serde](https://serde.rs/) and serde_json (Rust) | Passing data to the interface | MIT or Apache-2.0 |

### Fonts

PDF Studio includes 135 open-source font families (in the `fonts` folder of the app), from [Google Fonts](https://github.com/google/fonts) and, for Noto Sans Bengali, the [Noto project](https://notofonts.github.io/). Most are under the [SIL Open Font License 1.1](https://openfontlicense.org/); Permanent Marker, Roboto Slab, Satisfy and Special Elite are under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). Each family's licence file is next to its fonts. They were converted to fixed styles (Regular, Bold, Italic, Bold Italic) and their hinting was removed; `scripts/build-fonts.py` makes them from the original files.

When you use a font, the letters you use are embedded into the PDF you save, as any app does when it prints to PDF. Fonts you add from Google Fonts are downloaded to your computer under their own open licences, and the list of them, `src/lib/googleFonts.json`, is made by `scripts/build-font-list.py`. The same goes for fonts installed on your computer.

### Dictionary

The files in the `dictionary` folder of the app are made by `scripts/build-dictionary.py` from these open sources. Meanings were selected, shortened, combined and, where none existed in Bangla, translated.

| Source | What is taken from it | License |
|---|---|---|
| [Open English WordNet 2025](https://en-word.net/), derived from [Princeton WordNet](https://wordnet.princeton.edu/) | English meanings, examples and synonyms | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and the [WordNet License](https://wordnet.princeton.edu/license-and-commercial-use) |
| [English Wiktionary](https://en.wiktionary.org/) and its contributors, through the [cluesurf/wiktionary-english](https://huggingface.co/datasets/cluesurf/wiktionary-english) extract | English meanings, pronunciations, word forms, Bangla translations, English meanings of Bangla words | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [Bangla Wiktionary](https://bn.wiktionary.org/) and its contributors | Bangla meanings of English and Bangla words | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [FrequencyWords](https://github.com/hermitdave/FrequencyWords), from [OpenSubtitles](https://www.opensubtitles.org/) | Which Bangla words are common | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |

Meanings marked ≈ in the app were translated by a computer with [IndicTrans2](https://github.com/AI4Bharat/IndicTrans2) (MIT). The model itself is not part of the app.

The dictionary files as a whole are therefore available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), not under the MIT License of the app's code.

### About LibreOffice

The Mac installer of PDF Studio includes an unmodified official build of LibreOffice, and the app can download the same version on every system. It comes from [download.documentfoundation.org](https://download.documentfoundation.org/libreoffice/stable/) and checked against its published SHA-256.

LibreOffice's own license and credits files are included inside that copy (the `converter` folder in `/Library/Application Support/PDF Studio` or in the app's data folder). The complete source code of LibreOffice is available from [libreoffice.org](https://www.libreoffice.org/about-us/source-code/). LibreOffice is a trademark of The Document Foundation; PDF Studio is not affiliated with or endorsed by The Document Foundation.

## Used only to build and test

Vite, TypeScript, Tailwind CSS, PostCSS, Autoprefixer, ESLint, Prettier, Vitest and the Tauri CLI are used during development. They are not shipped inside the app. All are under MIT or similar permissive licenses.

The full license text of each project is included with its package in `node_modules` and in the Cargo registry when you build from source.
