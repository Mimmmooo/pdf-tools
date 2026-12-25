# What's new in PDF Studio

This file is shown in the app (the **?** button → **What's new**), in the update pop-up and as
the text of each GitHub release. Add a section for every version, newest first, in this format.
A version for some systems only names them: `## 1.2.3 (date) [Windows, Linux]`.

## 0.29.0 (2026-12-25)

- **Picture tools on the ribbon.** Click a picture and the ribbon shows what can be done with it:
  **Crop**, turn left or right, flip left to right or upside down, a new look (**Greyscale**,
  **Black and white**, **Brighter**, **Darker**, **More contrast**, **Make white see-through**),
  **−** and **+** for its size, and **Read text**. They work on pictures you add and on the
  page's own pictures, and each change is one step to undo.
- **Crop a picture.** **Crop** puts a frame on the picture: drag its sides or corners, or drag the
  whole frame to another part. **Enter** or **✓** cuts the picture to it, **Esc** or **✕** leaves
  the picture whole, and a click elsewhere on the page cuts it too.
- **More text is read in screenshots and pictures.** A line that was read without certainty the
  first time, such as white words on a coloured button or a bar, is read once more on its own and
  kept when that reading is sure. "১২" between Bangla words is no longer read as "$২", and
  **Read text** on one picture reads it as finely as its pixels allow.
- **Changing several lines of a picture's text no longer piles them up.** Dragging over a heading
  and the lines under it gave them all the heading's size, so they overlapped. Now the lines of
  one size are changed together and the others stay as they are.
- **A smaller project to download.** The text-reading data is no longer kept with the source
  code: it is fetched, and checked, when the app is built.

## 0.28.0 (2026-12-25)

- **Photos of pages become clean scans.** In **Convert → Images to PDF**, choose **Photos of
  pages** to have each photo of a document, a certificate or an ID card cut out of the desk it
  lies on, made straight when it was taken at an angle, at its true shape, and freed of shadows
  and uneven light. Choose colour, grey, or black and white for the sharpest text and the smallest
  file. It all happens on your computer.
- **Make a PDF smaller.** **Convert → Smaller PDF** shrinks the pictures of a PDF, for sending by
  e-mail or uploading to a form: **A little**, **Balanced** or **Smallest**. Text, links and forms
  stay as they are, and the text of scanned pages is read just as well afterwards. A PDF that
  cannot be made smaller is left alone.
- **Make a picture larger or smaller with a click.** A selected picture has **−** and **+**
  buttons under it, and the **−** and **+** keys do the same: the picture grows or shrinks around
  its middle and keeps its shape. A few presses in a row are undone as one step.
- **The eraser takes away part of what you added.** Besides pen drawings, it now erases just the
  part it moves over of rectangles, ellipses, lines, arrows, highlights, underlines,
  strikethroughs and pictures you added, also once such a picture is part of the page.
  **Whole item** removes everything it touches. The page's own pictures and scans are left alone,
  and the eraser now always sits next to the pen.
- **Fewer files to choose from on the download page.** Each release now lists only the installers
  and what the app's updater reads.

## 0.27.2 (2026-12-24)

- **Reading a picture no longer ties the text behind it to it.** After **Read text** on a picture
  that covers part of the page, the text under it could still be taken along when the picture
  moved, and the picture's own words were sometimes missed where they met lines of the page. Now
  the app waits until the picture is fully loaded before it decides what is hidden, also for lines
  the picture covers only in part, and the picture's words can be clicked and changed even where
  they lie over text of the page.
- **Choosing several lines is surer.** A drag may now start in the margin or between two lines,
  and a quick drag is no longer lost: the lines under it are chosen and change together as one
  text.
- **A click chooses one word, also on text changed before.** Clicking a word you changed earlier
  opened all of the changed text with everything chosen. Now just the clicked word is chosen, in a
  single line, a passage or the rest of the line that moved along. The same is true on lines whose
  words the app could not tell apart at first.
- **Pictures are read again after an update.** What was read from pictures is kept so that they
  open at once, but it was kept across updates too, so a better way of reading never showed on
  pictures read before. Now each update reads them again, once, with everything it reads better.

## 0.27.1 (2026-12-23)

- **A picture put over text works like any other.** Its words were not read when it covered text
  of the page, and dragging it took that hidden text along, or took hold of the text instead of
  the picture. Now the text under it stays where it is, hidden, and the picture's own words are
  read. Text drawn on top of a picture still moves with it, and text under a see-through stamp
  can still be changed.
- **Choosing lines right after changing a word.** While a word was open, dragging over other lines
  only closed it. Now it finishes the word and chooses those lines at once; a click on another
  word opens that word straight away.

## 0.27.0 (2026-12-23)

- **Moved pictures no longer show their text twice.** When you moved a picture whose text had been
  read, its words were found both at the old place and at the new one, one over the other. Now
  they are only where the picture is, also in the exported PDF.
- **Edit one word, or a whole passage.** With **Edit existing text**, a click on a word changes
  just that word. The rest of the line stays as the page draws it: when the new word is longer or
  shorter, it moves along, looking just as before. Drag over several words or lines to change them
  together as one text.
- **Passages flow again.** A changed passage wraps to the width of the old one, and the rest of
  the paragraph comes along. Justified, centred and right-aligned text, first-line indents and
  hanging lists keep their shape. Enter starts a new paragraph.
- **Moved pictures take their text along at once.** Search and text selection find the words of a
  moved picture at its new place straight away, and none of a removed one.
- **Bangla words can be clicked one by one,** also in PDFs that draw some joined letters like
  spaces.

## 0.26.0 (2026-12-23)

- **Edit existing text keeps words and lines whole.** In justified paragraphs, spaced-out headings
  ("S U M M A R Y"), lines with wide gaps between words, small capitals and text in the Mac's own
  font, every word, and sometimes every letter, came as a piece of its own. Now a whole line is one
  piece again, as in PDFs from Word, Google Docs, browsers, LaTeX and Pages; table cells and
  columns still stay apart.
- **Bangla from Mac programs can be edited.** Pages, TextEdit and Preview save Bangla in a way
  whose joined letters cannot be taken back out of the PDF, so editing showed "দ=াল" for
  "দ্যাল". Such Bangla is now read from the page, also when you export text or convert to Word.
- **Italic and bold are kept when you edit text in pictures and scans.** Italic text stayed
  upright after editing, and plain text in some fonts turned bold. Both are now told far more
  surely.
- **Bangla lines with English words stay one line** when you edit them, also after you export
  and open the PDF again: English words and digits in another font made the line come apart.
- **Struck-through and underlined text in pictures is read.** Lines with a line through them were
  left out, large text with a thick line through it as well, and letters such as "p" and "g" that
  touch an underline were lost. Letters cut by the line are put right too ("thc" is "the").
- **Photos of a page are read better and sooner:** a white sheet on a dark desk no longer turns
  dark, the dark corners of a photo are no longer read as letters, and the sides of the sheet do
  not run into the text.
- **No more lost or doubled words** where the two reading engines saw a word a little apart:
  "$48" for "$48,300", or "A A" for "A".

## 0.25.0 (2026-12-23)

- **Grey and pale text is read.** Light grey text, as in many apps and websites, was taken for a
  watermark and came out in scattered pieces, or not at all. It is now read like any other text;
  watermarks such as "DRAFT" are still read on their own, and grey text that lies on one stays.
- **Tables in pictures are read row by row**, so copied text keeps each row together.
- **Fewer stray signs:** icons in menus and side bars, boxes to tick, and the edges of buttons are
  no longer read as letters such as "©", "@", "(a)" or "]". Codes such as INV-20419 keep their
  capitals.
- **Search finds curly quotes and dashes** when you type straight ones, and the other way round:
  "it's" finds "it’s", and 4-9 finds 4–9.

## 0.24.0 (2026-12-23)

- **Small text in screenshots is read far better.** Pictures whose letters are only a few pixels
  high, such as screenshots of apps, error messages and code, are now drawn larger before they are
  read. A screenshot made small on the page could lose two thirds of its words; now it is read as
  well as at full size, with fewer wrong letters and numbers.
- **Pictures added to a PDF that was read before are read too.** In a PDF exported from PDF Studio,
  or one another program had read, the text of new pictures was not read at all. Now only the
  pictures read then are left as they are.
- **Fewer stray signs** in English pictures: rings and dots are no longer taken for Bangla digits.
- **Notes float over the page.** Messages such as "updated to version" or "Reading the text in the
  pictures" now pop up under the top bar, so the toolbar and the page no longer move down.
- **Take steps out of the edit history.** Each step has a × (or press Delete on it). Taking out the
  step shown goes back to the one before it.

## 0.23.0 (2026-12-22)

- **Text that runs up, down or upside down is read.** The name beside a chart's axis, narrow table
  headers, a book's spine and pages scanned sideways or upside down can now be selected, copied,
  searched and exported, in English and Bangla. So can signs with their letters one below the
  other. Before, such text was missing or left stray letters among the rest.
- **Text at a slant is read as well:** the names below a chart's bars, stamps, and watermarks
  such as "DRAFT" across a page. The text that a watermark covers is read without it. Photos of a
  page held at an angle of up to 20 degrees are straightened first.
- **Letters at the very edge of a picture are kept.** In cropped screenshots, Bangla words that
  touched the edge could be missing.
- **Pictures of nearly every format.** Besides JPG, PNG, WebP, GIF and BMP you can now add TIFF
  (scans with many pages too), HEIC and HEIF from iPhones, AVIF, JPEG XL, JPEG 2000, SVG, icons,
  Photoshop files, TGA, PCX, QOI, PNM and the raw photos of cameras. Their text is read as in all
  others, on every system and without the internet.
- **Signs and boards on photos are read** on their own, without the leaves and stones around them.
  Photos without text are done sooner.
- **Fewer wrong signs:** the answers A, B, C, D of a question, brackets in program code, Bangla
  years, and tables of numbers that come after a Bangla page.
- **Selecting text in one place takes nothing from another.** Columns that stand close together
  are kept apart, each paragraph is selected as a whole before the one beside it, and a label that
  runs up the page is selected along itself.
- **Large headings beside small print** come out whole: "BIG NEWS", not "B G N EWS".
- **Single numbers in tables and charts** are found more often, and columns of digits no longer
  leave stray signs.
- **Converting a page scanned sideways** gives a level page in Word and lines in the right order in
  text files.
- The button that reads the text of a picture is only an icon now; its name shows when the pointer
  rests on it.
- Pages you have opened before are read once more, to get the better text.

## 0.22.0 (2026-12-21)

- **The text in a picture you add is read straight away.** Once the picture is in place and you
  click elsewhere, or click **Read text** under it, it becomes part of the page. Its text can then
  be selected, copied, searched, edited and moved at once: no need to export the PDF and open it
  again. The same happens after you move a picture, and the text you changed in it goes along.
- **Read the text in every picture at once.** The new button next to **Search** reads all the
  pictures of the PDF, page by page; click it again to stop. Every picture is read now, also small
  ones and pages with very many: only pictures too small to hold a letter are left out.
- **Read text works on the PDF's own pictures too.** Select one with **Select and move** and click
  **Read text** to read it now.
- **Install from the terminal** has its own page, behind a button in the README.
- **What's new** shows the two latest versions, and the note after an update goes away by itself.
- **Suggest / Report** in **About** writes to us about an idea or a problem.

## 0.21.0 (2026-12-21)

- **Exported PDFs carry the text of their pictures.** When you export a PDF, the text read from
  its scans, photos and screenshots is written into it, invisibly, so it can be selected and
  searched in every PDF program. There is no separate conversion for this any more: **Searchable
  PDF** is gone from **Convert**. Pages you have opened before are ready at once.
- **Numbers and labels in pictures are read more exactly:** "1O5" becomes 105, "64 G8" becomes
  64 GB, and a label stays apart from its value, as in "No: BX0583216", without the label twice.
- **Install with one command.** The README has a command for Windows, Mac and Ubuntu that
  downloads and installs the newest version from the terminal.
- The user manual's contents list leads to every section again.

## 0.20.0 (2026-12-21)

- **Scans you have opened before are ready at once.** What was read from their pictures is kept on
  this computer, so selecting, copying and searching the text of a scanned book opened again
  takes a second or two instead of ten or more per page.
- **Searching a scanned PDF is about twice as fast:** several pages are read at the same time.
- **The window no longer stutters while scans are read.** The pictures are made ready to be read
  in the background, and scrolling through a scanned book stays smooth.
- **Large PDFs open faster.** A 94 MB textbook shows its first page in under 1.5 seconds instead of
  over 4.5.

## 0.19.0 (2026-12-21)

- **English text and numbers in pictures are read even more exactly.** A second reading engine
  reads every piece of English text once more, and the two readings correct each other. About
  half of the mistakes that were left are gone: amounts in blurry receipts and photos ("165.00",
  not "165.68"), table cells, row numbers, buttons such as **Retry**, and English words between
  Bangla ones.
- Reading English pictures takes about as long as before. The app is about 22 MB larger.

## 0.18.0 (2026-12-21)

- **Text in pictures is read far more exactly**, in English and Bangla. This helps selecting,
  copying, searching, **Edit existing text** and converting scans.
- **Numbers, tables, receipts, forms and charts:** every cell and label is also read on its own, so
  far fewer decimal points, times and single numbers are lost.
- **Coloured buttons, table headers, dark screenshots and faint grey text** are read too.
- Small and blurry pictures, such as screenshots and compressed scans, no longer come out garbled.
- Pages scanned or photographed at a slight angle are straightened before they are read.
- Joined Bangla letters such as ন্ত, ণ্ঠ and ষ্ট, and the mark ঁ, are checked with the built-in
  dictionary. Bangla and English on one line are told apart better.
- Reading no longer hangs when the computer is short of memory for a picture.

## 0.17.0 (2026-12-20)

- **Select and move takes hold of everything on the page:** not only what you added, but also the
  text, pictures, drawings and notes the PDF had already. Drag to move, or press Delete to remove.
- **Work on several items at once:** drag a box around them, Shift-click them, or press
  Ctrl/⌘ + A for the whole page. The arrow keys move them in small steps.
- Text on a picture, a coloured box or in a frame moves along with it.
- **Selecting text in pictures is exact.** A drag that starts or ends beside the words, between
  lines or in the margin no longer selects half the page or nothing.
- **Edit existing text** works on the text in every picture, not only on fully scanned pages. The
  new text gets a font like the one in the picture, bold where that was bold.
- No faint traces of old letters are left around replaced text on small page views.
- The note **Reading the text in pictures…** no longer covers the page.

## 0.16.0 (2026-12-20)

- **Select text inside pictures.** Scans, photos and screenshots in a PDF are read on your
  computer, in Bangla and English. Select, copy and search their words like any other text.
- **Images to PDF** makes the text in the pictures selectable in every PDF program, not only in
  PDF Studio. The new **Searchable PDF** under **Convert** does the same for a PDF you have.
- **Scans read better:** photos with shadows, light text on dark pages, posters, and pages with
  Bangla and English together. This also helps **Edit existing text** and converting scans.
- **135 built-in fonts**, up from 49. Search the font list by name, also by the name of a Microsoft
  Office font: typing Calibri finds the free font that matches it.
- **Get more fonts:** add any of the 2,000 fonts of Google Docs from the font list. Each one is
  downloaded when you add it, and works offline from then on.
- **Dropper** next to every colour choice: click anywhere on the screen to take that exact colour.
  On Linux it takes colours from the PDF Studio window.
- The **width of the pen, shapes and eraser** is a slider from narrow to wide. A selected drawing
  shows the new width while you move it.
- **Tidier toolbars:** buttons that belong together stand together, and the text tools fit on one
  row.

## 0.15.0 (2026-12-20)

- **Your work is kept at once.** Every change is stored on your computer as soon as you make it.
  After a crash or a power cut, PDF Studio opens your PDFs again with everything you did.
- **Edit history:** a button in the toolbar lists every step. Click one to see the PDF as it was
  then, and go back or forward as you like. The history is still there the next time.
- **Export** takes the place of **Save as**: it writes your work to a PDF file. If you close a PDF
  without exporting, your changes wait under **Not exported yet** on the start screen.
- **Eraser** for pen drawings: it appears next to the pen. Erase only the part you move over, or
  the whole line you touch.
- Edited text no longer turns into small boxes in the saved PDF or in **Organize pages**. This
  happened to letters that the PDF's own font does not have.
- **Edit existing text** opens the whole line when the PDF joins letters such as ff, fi and ffi.
  Before, it opened only a piece of the line.
- Clicking text you changed and saved shows the new text, not the old text under it.
- Your edits stay editable after a look at **Organize pages**, if you change no pages there.
- Text you are still typing is kept when you export (also with Ctrl/⌘ + S), close a tab or quit.
- **Organize pages** keeps the PDF's **Contents** list when you rotate, move, delete, extract or
  split pages. **Add PDFs** adds the contents of the other files too.
- Links between pages still lead to the right page after you organize pages. Before, they stopped
  working, and a link to a deleted page could leave that page hidden in the file.

## 0.14.0 (2026-12-19)

- **Contents:** the sidebar has a second tab with the sections of a book or document. Click one to
  go there; the section you are reading is marked.
- Links in a PDF work: to other pages, and to web pages and e-mail addresses. After a jump, a
  small button takes you back to the page you came from.
- **Print** (Ctrl/⌘ + P), also with marks you have not saved yet.
- A PDF opens at the page where you stopped reading, and tabs keep their page.
- **Document details:** the size, pages, title, author and dates of a PDF.
- Zoom is now next to the book view and full screen buttons at the bottom right, also in full
  screen. Click the percentage for more sizes. The buttons hide while the pointer rests.
- **Editing existing text** changes only the text. The page behind it stays exactly as it was: no
  more boxes or smudges on tables, coloured cells, pictures and lines close together, also while
  you type. Saved text keeps the spaces of the PDF's own font, which could turn into small boxes.
- **Edit** has each tool in one place: everything you add to a page is under **Insert**.
- Mac: the app icon keeps the colours of your theme when PDF Studio is closed, and in Finder and
  Launchpad. If you updated from an older version, allow it once under **?** → **Themes**.

## 0.13.0 (2026-12-19)

- **Dictionary:** select a word or phrase in a PDF and click the small button above it to see what
  it means. **BN** and **EN** switch between Bangla and English. It knows English and Bangla words,
  their forms, and phrases, and works without internet.
- PDF Studio is now a PDF app for your system: it is listed under **Open with** and can be chosen as
  the default app for PDFs. A PDF opened this way gets a tab in the window that is already open.
- PDF to pictures is one **Images** choice now, with PNG, JPG, WebP, TIFF, BMP and GIF. The
  automatic format picks JPG for photos and scans, and PNG for text and drawings.
- When converting a PDF, choose **All** pages, or **Custom** to type the page numbers.
- Mac: the separate **Uninstall PDF Studio** app is gone. To remove PDF Studio, move it to the
  Trash. The old uninstaller is removed after the update; your Mac may ask for your password once.

## 0.12.0 (2026-12-19)

- **Insert** in Edit mode: pictures, equations, text boxes, notes and shapes, placed in the middle
  of the page you are looking at.
- Equations: type one or build it from fractions, roots, sums, integrals, matrices and more, with
  a live preview. Double-click an equation to change it. The **Ω** button adds mathematical signs
  and Greek letters to any text.
- Selected items have handles to resize them and a **×** to remove them, so the delete button in
  the toolbar is gone. The Delete key still works.
- Scanned pages, and pages whose letters are only drawn shapes (many Bangla books), are now read
  on your computer, in Bangla and English. Their text can be clicked and replaced in **Edit**, and
  it comes along when you convert them to Word or text instead of leaving blank pages.
- Replaced text keeps the PDF's own font, also when that font is not installed on your computer.
- Moving replaced text no longer brings the old text back at its first place.
- PDF to Word: tables drawn with lines keep their rows, columns, merged cells and colours, and
  formulas, charts and drawings are kept as pictures. Sideways pages keep their text.
- Tables also come along to OpenDocument, text, Markdown and web pages.
- Bangla text from PDFs has its spaces in the right places.
- The Convert screen has the look of the rest of the app: choose **From PDF** or **To PDF**, then
  a format. You can convert only some pages of a PDF.
- 49 built-in font families: Noto Sans Math is new.

## 0.11.0 (2026-12-18)

- 48 font families come with the app, so they work on every computer without installing
  anything: the fonts of the Google Docs menu (Roboto, Lora, Montserrat, Merriweather, Playfair
  Display, Caveat and more), fonts with the same letter widths as Calibri, Cambria, Arial, Times
  New Roman, Courier New and Georgia (Word documents keep their layout), popular fonts such as
  Open Sans, Lato, Poppins and Inter, and Bangla fonts.
- Bangla fonts: Noto Sans Bengali, Noto Serif Bengali, Hind Siliguri, Baloo Da 2, Tiro Bangla,
  Anek Bangla, Galada, Atma and Mina. They have their own group in the font list.
- Bangla text can be added and replaced in **Edit**. Joined letters (ক্ষ, শ্র, ন্ধ্য…), vowel
  signs and র-ফলা are drawn correctly in the saved PDF, and the text can be copied and searched
  as real Bangla words.
- Bangla typed in a font without Bangla letters, such as Helvetica or Times, uses a matching Bangla
  font for those words instead of turning into "?". Other languages use Noto fonts the same way.
- Bangla text in a PDF can be clicked and replaced as whole lines, and the cover hides all of
  the old letters, including vowel signs that reach past the line.
- Bangla that an older PDF stores in drawing order ("িক" for "কি") is put back in typing order
  when you edit it or convert the PDF to text, Word or HTML.
- Page numbers, headers, footers and watermarks can be written in Bangla and other languages.

## 0.10.0 (2026-12-18)

- A simpler Convert screen: choose **From** and **To** in two lists, and add your file right
  below.
- PDF to Excel is gone. It only worked for the simplest tables.
- PDF to Word keeps much more of the original: highlights, shaded table cells, nested and
  numbered lists, tables whose text wraps, superscript and subscript, headers, footers and page
  numbers, and page breaks where the PDF has them.
- PDF to Word with **Exact layout** no longer hides text behind coloured areas or shifts it down
  the page.
- Bullets and ticks from Word files (•, ▪, ✓, ➢) no longer go missing in Word, OpenDocument and
  PowerPoint files made from a PDF.
- Bangla and other Indian scripts come out as real words when a PDF is converted to text, Word or
  HTML, and are found by search.
- PDF to text, Markdown and HTML keep lists, tables and headings, and drop repeated page headers
  and footers.
- Photos taken sideways on a phone are no longer turned when made into a PDF.
- PDF to OpenDocument without LibreOffice makes a real .odt file.
- Edited text keeps its exact colour: black text no longer turns grey.
- Page numbers, headers and footers are light on dark pages, so they can be read.
- **Write a document** starts empty, ready to type the title.
- Password-protected PDFs open for reading and search; **Edit** and **Organize** say why they are
  not available, instead of losing your changes when you save.

## 0.9.2 (2026-12-18)

- The name of a button near the edge of the window is no longer cut off.
- Linux: the text in dropdowns can be read in every theme.
- Linux: the title bar and the icon in the dock now follow your theme.

## 0.9.1 (2026-12-18) [Windows, Linux]

- PDF Studio is back on Windows and Linux, with everything the Mac app can do: edit mode, themes,
  create, convert, book view, full screen and automatic updates.
- Small downloads: add LibreOffice with one click from the Convert screen when you need it.
- Saving on Linux adds .pdf to the name when you leave it out.

## 0.9.0 (2026-12-17)

- Book view: two pages side by side, with the new button at the bottom right of the page.
- Full screen: only the PDF, on the whole screen (Ctrl/⌘ + Shift + F). It also works together with
  the book view. The arrow keys turn the pages and Esc ends it.
- The arrow button now hides the whole toolbar together with the Edit ribbon. A small handle at the
  top brings them back.
- The search button is now in the toolbar. The search box is smaller, closes when you click
  anywhere else, and you can drag its bottom-left corner to resize it.
- Click the logo to go to the start screen; your PDFs stay open in their tabs.
- Cleaner start screen, without the buttons at the top.
- Updates are only offered when there is something new for your system.

## 0.8.0 (2026-12-17)

- The logo and the Dock icon now take the colours of your theme, including your own themes.
- New Mac installer with options: the full installation, or only the app without LibreOffice.
- Add LibreOffice later with one click from the Convert screen. A stopped download continues
  where it left off.
- Basic conversions without LibreOffice: PDF to Word and Excel, and .docx and .txt to PDF.
- PDF Studio is now protected against being deleted by accident: macOS asks for your password.
- Uninstall easily: open Uninstall PDF Studio in Applications, or use Preferences.
- Much smaller updates: LibreOffice is no longer downloaded again with every new version. If you
  update from 0.7.0 inside the app, add LibreOffice once from the Convert screen.
- About page: the people behind PDF Studio, and a way to send a suggestion or leave a star.

## 0.7.0 (2026-12-15)

- New ? button at the top right: themes, preferences, updates, keyboard shortcuts and what's new.
- 11 themes: Daylight, Sakura, Mint, Sky, Paper, Midnight, Magenta, Ocean, Forest, Ember and Graphite.
- Make your own themes: pick the colours and see them on the whole window right away.
- Automatic updates: PDF Studio tells you about new versions and what they bring. Choose to be
  asked, to download in the background, to install when you quit, or to turn it off.
- Recent files on the start screen (optional).
- Preferences for how PDFs open, page thumbnails and reduced motion.

## 0.6.1 (2026-12-14)

- Compact toolbars: buttons show icons, with their name and shortcut when you point at them.

## 0.6.0 (2026-12-14)

- Text formatting in Edit mode: fonts, size, bold, italic, underline, spacing, case and colours.
- Use any font installed on your computer.
- Floating search with every match listed (Ctrl/⌘ + F).
- Replaced text keeps the look of the original, also on slides and coloured pages.
- Better PDF to Word: page colours, underlines and line spacing are kept.

## 0.5.0 (2026-12-13)

- Create PDFs: blank pages, a written document, or several files combined into one.
- Page numbers, headers, footers and watermarks.
