#!/usr/bin/env python3
"""Build the fonts that ship with PDF Studio (src-tauri/fonts).

Usage:
    git clone --depth 1 --filter=blob:none --sparse https://github.com/google/fonts.git gf
    python3 scripts/build-fonts.py gf            # needs: pip install fonttools
    python3 scripts/build-fonts.py gf --all      # builds every family again, not only missing ones
    # Noto Sans Bengali comes from /usr/share/fonts/truetype/noto (Debian/Ubuntu: fonts-noto-core).

Every font is open source (SIL Open Font License or Apache License), from the Google Fonts
repository. Variable fonts are turned into plain Regular, Bold, Italic and Bold Italic files,
because PDF files embed one fixed style at a time. The licence of each family is copied next
to its fonts.

The list: the fonts of the Google Docs font menu, fonts with the same letter widths as the
Microsoft Office fonts (so Word documents keep their layout), popular fonts, a font for mathematics,
and Bangla fonts.
"""

import shutil
import subprocess
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

# family name: (folder in google/fonts, {style: (file, {axis: value})})
# Styles: R = Regular, B = Bold, I = Italic, BI = Bold Italic.
FOUR = ("R", "B", "I", "BI")


def variable(folder, upright, italic=None, axes=None, styles=FOUR):
    """A family made from one or two variable font files."""
    extra = axes or {}
    files = {}
    for style in styles:
        source = italic if style in ("I", "BI") else upright
        if source is None:
            continue
        files[style] = (source, {"wght": 700 if "B" in style else 400, **extra})
    return folder, files


def static(folder, **files):
    """A family whose styles are separate files already."""
    return folder, {style: (name, {}) for style, name in files.items()}


# Noto fonts as Debian and Ubuntu ship them (package fonts-noto-core), for the few families
# whose google/fonts version does not suit. The licence comes from the google/fonts folder.
NOTO_STATIC = "/usr/share/fonts/truetype/noto"

FAMILIES = {
    # The Google Docs font menu.
    "Caveat": variable("ofl/caveat", "Caveat[wght].ttf", styles=("R", "B")),
    "Comfortaa": variable("ofl/comfortaa", "Comfortaa[wght].ttf", styles=("R", "B")),
    "EB Garamond": variable("ofl/ebgaramond", "EBGaramond[wght].ttf", "EBGaramond-Italic[wght].ttf"),
    "Lexend": variable("ofl/lexend", "Lexend[wght].ttf", styles=("R", "B")),
    "Lobster": static("ofl/lobster", R="Lobster-Regular.ttf"),
    "Lora": variable("ofl/lora", "Lora[wght].ttf", "Lora-Italic[wght].ttf"),
    "Merriweather": variable(
        "ofl/merriweather",
        "Merriweather[opsz,wdth,wght].ttf",
        "Merriweather-Italic[opsz,wdth,wght].ttf",
        {"opsz": 12, "wdth": 100},
    ),
    "Montserrat": variable("ofl/montserrat", "Montserrat[wght].ttf", "Montserrat-Italic[wght].ttf"),
    "Nunito": variable("ofl/nunito", "Nunito[wght].ttf", "Nunito-Italic[wght].ttf"),
    "Oswald": variable("ofl/oswald", "Oswald[wght].ttf", styles=("R", "B")),
    "Pacifico": static("ofl/pacifico", R="Pacifico-Regular.ttf"),
    "Playfair Display": variable(
        "ofl/playfairdisplay", "PlayfairDisplay[wght].ttf", "PlayfairDisplay-Italic[wght].ttf"
    ),
    "Roboto": variable(
        "ofl/roboto", "Roboto[wdth,wght].ttf", "Roboto-Italic[wdth,wght].ttf", {"wdth": 100}
    ),
    "Roboto Mono": variable("ofl/robotomono", "RobotoMono[wght].ttf", "RobotoMono-Italic[wght].ttf"),
    "Roboto Serif": variable(
        "ofl/robotoserif",
        "RobotoSerif[GRAD,opsz,wdth,wght].ttf",
        "RobotoSerif-Italic[GRAD,opsz,wdth,wght].ttf",
        {"GRAD": 0, "opsz": 12, "wdth": 100},
    ),
    "Spectral": static(
        "ofl/spectral",
        R="Spectral-Regular.ttf",
        B="Spectral-Bold.ttf",
        I="Spectral-Italic.ttf",
        BI="Spectral-BoldItalic.ttf",
    ),
    # Same letter widths as Calibri, Cambria, Arial, Times New Roman, Courier New and Georgia,
    # and a free Comic Sans look-alike.
    "Carlito": static(
        "ofl/carlito",
        R="Carlito-Regular.ttf",
        B="Carlito-Bold.ttf",
        I="Carlito-Italic.ttf",
        BI="Carlito-BoldItalic.ttf",
    ),
    "Caladea": static(
        "ofl/caladea",
        R="Caladea-Regular.ttf",
        B="Caladea-Bold.ttf",
        I="Caladea-Italic.ttf",
        BI="Caladea-BoldItalic.ttf",
    ),
    "Arimo": variable("ofl/arimo", "Arimo[wght].ttf", "Arimo-Italic[wght].ttf"),
    "Tinos": static(
        "ofl/tinos",
        R="Tinos-Regular.ttf",
        B="Tinos-Bold.ttf",
        I="Tinos-Italic.ttf",
        BI="Tinos-BoldItalic.ttf",
    ),
    "Cousine": static(
        "ofl/cousine",
        R="Cousine-Regular.ttf",
        B="Cousine-Bold.ttf",
        I="Cousine-Italic.ttf",
        BI="Cousine-BoldItalic.ttf",
    ),
    "Gelasio": variable("ofl/gelasio", "Gelasio[wght].ttf", "Gelasio-Italic[wght].ttf"),
    "Comic Neue": static(
        "ofl/comicneue",
        R="ComicNeue-Regular.ttf",
        B="ComicNeue-Bold.ttf",
        I="ComicNeue-Italic.ttf",
        BI="ComicNeue-BoldItalic.ttf",
    ),
    # Popular fonts.
    "Open Sans": variable(
        "ofl/opensans", "OpenSans[wdth,wght].ttf", "OpenSans-Italic[wdth,wght].ttf", {"wdth": 100}
    ),
    "Lato": static(
        "ofl/lato",
        R="Lato-Regular.ttf",
        B="Lato-Bold.ttf",
        I="Lato-Italic.ttf",
        BI="Lato-BoldItalic.ttf",
    ),
    "Poppins": static(
        "ofl/poppins",
        R="Poppins-Regular.ttf",
        B="Poppins-Bold.ttf",
        I="Poppins-Italic.ttf",
        BI="Poppins-BoldItalic.ttf",
    ),
    "Inter": variable(
        "ofl/inter", "Inter[opsz,wght].ttf", "Inter-Italic[opsz,wght].ttf", {"opsz": 14}
    ),
    "Raleway": variable("ofl/raleway", "Raleway[wght].ttf", "Raleway-Italic[wght].ttf"),
    "PT Sans": static(
        "ofl/ptsans",
        R="PT_Sans-Web-Regular.ttf",
        B="PT_Sans-Web-Bold.ttf",
        I="PT_Sans-Web-Italic.ttf",
        BI="PT_Sans-Web-BoldItalic.ttf",
    ),
    "PT Serif": static(
        "ofl/ptserif",
        R="PT_Serif-Web-Regular.ttf",
        B="PT_Serif-Web-Bold.ttf",
        I="PT_Serif-Web-Italic.ttf",
        BI="PT_Serif-Web-BoldItalic.ttf",
    ),
    "Work Sans": variable("ofl/worksans", "WorkSans[wght].ttf", "WorkSans-Italic[wght].ttf"),
    "Source Sans 3": variable(
        "ofl/sourcesans3", "SourceSans3[wght].ttf", "SourceSans3-Italic[wght].ttf"
    ),
    "Libre Baskerville": variable(
        "ofl/librebaskerville",
        "LibreBaskerville[wght].ttf",
        "LibreBaskerville-Italic[wght].ttf",
    ),
    "Crimson Text": static(
        "ofl/crimsontext",
        R="CrimsonText-Regular.ttf",
        B="CrimsonText-Bold.ttf",
        I="CrimsonText-Italic.ttf",
        BI="CrimsonText-BoldItalic.ttf",
    ),
    "Dancing Script": variable("ofl/dancingscript", "DancingScript[wght].ttf", styles=("R", "B")),
    "Amatic SC": static("ofl/amaticsc", R="AmaticSC-Regular.ttf", B="AmaticSC-Bold.ttf"),
    "Noto Sans": variable(
        "ofl/notosans", "NotoSans[wdth,wght].ttf", "NotoSans-Italic[wdth,wght].ttf", {"wdth": 100}
    ),
    "Noto Serif": variable(
        "ofl/notoserif",
        "NotoSerif[wdth,wght].ttf",
        "NotoSerif-Italic[wdth,wght].ttf",
        {"wdth": 100},
    ),
    "Noto Sans Mono": variable(
        "ofl/notosansmono", "NotoSansMono[wdth,wght].ttf", axes={"wdth": 100}, styles=("R", "B")
    ),
    # Mathematics: operators, arrows, sets and the slanted letters of formulas.
    "Noto Sans Math": static("ofl/notosansmath", R="NotoSansMath-Regular.ttf"),
    # Bangla.
    # Noto Sans Bengali 2.001, the last version with whole shapes for joined letters: the
    # newer one in google/fonts places marks in a way the PDF writer (fontkit) gets wrong.
    "Noto Sans Bengali": static(
        NOTO_STATIC, R="NotoSansBengali-Regular.ttf", B="NotoSansBengali-Bold.ttf"
    ),
    "Noto Serif Bengali": variable(
        "ofl/notoserifbengali",
        "NotoSerifBengali[wdth,wght].ttf",
        axes={"wdth": 100},
        styles=("R", "B"),
    ),
    "Hind Siliguri": static(
        "ofl/hindsiliguri", R="HindSiliguri-Regular.ttf", B="HindSiliguri-Bold.ttf"
    ),
    "Baloo Da 2": variable("ofl/balooda2", "BalooDa2[wght].ttf", styles=("R", "B")),
    "Tiro Bangla": static("ofl/tirobangla", R="TiroBangla-Regular.ttf", I="TiroBangla-Italic.ttf"),
    "Anek Bangla": variable(
        "ofl/anekbangla", "AnekBangla[wdth,wght].ttf", axes={"wdth": 100}, styles=("R", "B")
    ),
    "Galada": static("ofl/galada", R="Galada-Regular.ttf"),
    "Atma": static("ofl/atma", R="Atma-Regular.ttf", B="Atma-Bold.ttf"),
    "Mina": static("ofl/mina", R="Mina-Regular.ttf", B="Mina-Bold.ttf"),
}

# More fonts of Google Workspace, and the closest open fonts to others of Microsoft Office (see
# LOOK_ALIKES in src/lib/fontNames.ts). Their files are found by name in the folder.
MORE = {
    "Abril Fatface": "ofl/abrilfatface",
    "Alegreya": "ofl/alegreya",
    "Alegreya Sans": "ofl/alegreyasans",
    "Anton": "ofl/anton",
    "Archivo": "ofl/archivo",
    "Archivo Black": "ofl/archivoblack",
    "Archivo Narrow": "ofl/archivonarrow",
    "Arvo": "ofl/arvo",
    "Bangers": "ofl/bangers",
    "Barlow": "ofl/barlow",
    "Barlow Condensed": "ofl/barlowcondensed",
    "Bebas Neue": "ofl/bebasneue",
    "Bitter": "ofl/bitter",
    "Cabin": "ofl/cabin",
    "Cardo": "ofl/cardo",
    "Cinzel": "ofl/cinzel",
    "Cormorant Garamond": "ofl/cormorantgaramond",
    "Courgette": "ofl/courgette",
    "Courier Prime": "ofl/courierprime",
    "Crimson Pro": "ofl/crimsonpro",
    "DM Sans": "ofl/dmsans",
    "DM Serif Display": "ofl/dmserifdisplay",
    "Dosis": "ofl/dosis",
    "Exo 2": "ofl/exo2",
    "Figtree": "ofl/figtree",
    "Fira Code": "ofl/firacode",
    "Fira Sans": "ofl/firasans",
    "Fjalla One": "ofl/fjallaone",
    "Great Vibes": "ofl/greatvibes",
    "IBM Plex Mono": "ofl/ibmplexmono",
    "IBM Plex Sans": "ofl/ibmplexsans",
    "IBM Plex Serif": "ofl/ibmplexserif",
    "Inconsolata": "ofl/inconsolata",
    "Indie Flower": "ofl/indieflower",
    "JetBrains Mono": "ofl/jetbrainsmono",
    "Josefin Sans": "ofl/josefinsans",
    "Jost": "ofl/jost",
    "Kalam": "ofl/kalam",
    "Karla": "ofl/karla",
    "Kaushan Script": "ofl/kaushanscript",
    "Libre Bodoni": "ofl/librebodoni",
    "Libre Franklin": "ofl/librefranklin",
    "Limelight": "ofl/limelight",
    "Literata": "ofl/literata",
    "Manrope": "ofl/manrope",
    "Mulish": "ofl/mulish",
    "Noto Sans Symbols 2": "ofl/notosanssymbols2",
    "Nunito Sans": "ofl/nunitosans",
    "Old Standard TT": "ofl/oldstandardtt",
    "Orbitron": "ofl/orbitron",
    "Outfit": "ofl/outfit",
    "Overpass": "ofl/overpass",
    "PT Mono": "ofl/ptmono",
    "PT Sans Narrow": "ofl/ptsansnarrow",
    "Patrick Hand": "ofl/patrickhand",
    "Permanent Marker": "apache/permanentmarker",
    "Pinyon Script": "ofl/pinyonscript",
    "Plus Jakarta Sans": "ofl/plusjakartasans",
    "Public Sans": "ofl/publicsans",
    "Quattrocento": "ofl/quattrocento",
    "Questrial": "ofl/questrial",
    "Quicksand": "ofl/quicksand",
    "Righteous": "ofl/righteous",
    "Roboto Condensed": "ofl/robotocondensed",
    "Roboto Slab": "apache/robotoslab",
    "Rokkitt": "ofl/rokkitt",
    "Rubik": "ofl/rubik",
    "STIX Two Text": "ofl/stixtwotext",
    "Sacramento": "ofl/sacramento",
    "Satisfy": "apache/satisfy",
    "Shadows Into Light": "ofl/shadowsintolight",
    "Sorts Mill Goudy": "ofl/sortsmillgoudy",
    "Source Code Pro": "ofl/sourcecodepro",
    "Source Serif 4": "ofl/sourceserif4",
    "Space Grotesk": "ofl/spacegrotesk",
    "Space Mono": "ofl/spacemono",
    "Special Elite": "apache/specialelite",
    "Stardos Stencil": "ofl/stardosstencil",
    "Teko": "ofl/teko",
    "Titillium Web": "ofl/titilliumweb",
    "UnifrakturMaguntia": "ofl/unifrakturmaguntia",
    "Urbanist": "ofl/urbanist",
    "Varela Round": "ofl/varelaround",
    "Vollkorn": "ofl/vollkorn",
    "Yanone Kaffeesatz": "ofl/yanonekaffeesatz",
    "Zilla Slab": "ofl/zillaslab",
}

STYLE_NAMES = {"R": "Regular", "B": "Bold", "I": "Italic", "BI": "Bold Italic"}


def set_names(font: TTFont, family: str, style: str) -> None:
    """Plain family and style names, the same on every system."""
    subfamily = STYLE_NAMES[style]
    postscript = f"{family.replace(' ', '')}-{subfamily.replace(' ', '')}"
    names = font["name"]
    for record in list(names.names):
        if record.nameID in (1, 2, 3, 4, 6, 16, 17, 21, 22, 25) or record.nameID >= 256:
            names.removeNames(nameID=record.nameID)
    for name_id, value in (
        (1, family),
        (2, subfamily),
        (3, f"{postscript};PDF Studio"),
        (4, f"{family} {subfamily}" if subfamily != "Regular" else family),
        (6, postscript),
    ):
        names.setName(value, name_id, 3, 1, 0x409)
        names.setName(value, name_id, 1, 0, 0)
    bold = "B" in style
    italic = "I" in style
    os2 = font["OS/2"]
    os2.usWeightClass = 700 if bold else 400
    # Bit 0 italic, bit 5 bold, bit 6 regular.
    os2.fsSelection &= ~(1 | 1 << 5 | 1 << 6)
    os2.fsSelection |= (1 if italic else 0) | (1 << 5 if bold else 0)
    if not bold and not italic:
        os2.fsSelection |= 1 << 6
    head = font["head"]
    head.macStyle = (1 if bold else 0) | (2 if italic else 0)
    # Fonts used in PDFs must allow embedding.
    os2.fsType = 0


def without_hinting(font: TTFont) -> None:
    """Drop the screen hinting (not used in PDFs), keeping every letter and feature."""
    options = subset.Options()
    options.hinting = False
    options.layout_features = ["*"]
    options.layout_scripts = ["*"]
    options.name_IDs = ["*"]
    options.name_languages = ["*"]
    options.glyph_names = False
    options.notdef_outline = True
    options.legacy_kern = True
    options.drop_tables = ["DSIG"]
    options.passthrough_tables = True
    subsetter = subset.Subsetter(options)
    subsetter.populate(glyphs=font.getGlyphOrder())
    subsetter.subset(font)


def find_files(source: Path, folder: str) -> dict:
    """The files of a family for each style: static ones, or variable ones with their settings."""
    names = sorted(path.name for path in (source / folder).glob("*.ttf"))
    files = {}
    for style, wanted in (("R", "Regular"), ("B", "Bold"), ("I", "Italic"), ("BI", "BoldItalic")):
        exact = [name for name in names if name.endswith(f"-{wanted}.ttf") and "[" not in name]
        if exact:
            files[style] = (exact[0], {})
            continue
        for name in names:
            if "[" not in name or ("-Italic[" in name) != ("I" in style):
                continue
            axes = {axis.axisTag: axis.defaultValue for axis in TTFont(source / folder / name)["fvar"].axes}
            if "wght" in axes:
                axes["wght"] = 700 if "B" in style else 400
            elif "B" in style:
                continue
            files[style] = (name, axes)
            break
    if "R" not in files and len(names) == 1:
        files["R"] = (names[0], {})
    if "R" not in files:
        sys.exit(f"No regular font in {folder}: {names}")
    return files


def licence_of(folder: Path) -> Path | None:
    for name in ("OFL.txt", "LICENSE.txt", "LICENSE"):
        if (folder / name).exists():
            return folder / name
    return None


def licence_folder(family: str, folder: str) -> str:
    """The google/fonts folder with the licence of a family (its own, or its namesake's)."""
    if folder.startswith("/"):
        return "ofl/" + family.lower().replace(" ", "")
    return folder


def main() -> None:
    arguments = [argument for argument in sys.argv[1:] if argument != "--all"]
    if len(arguments) != 1:
        sys.exit(__doc__)
    source = Path(arguments[0])
    out = Path(__file__).resolve().parent.parent / "src-tauri" / "fonts"
    folders = sorted(
        {folder for folder, _ in FAMILIES.values() if not folder.startswith("/")}
        | {licence_folder(family, folder) for family, (folder, _) in FAMILIES.items()}
        | set(MORE.values())
    )
    if (source / ".git").exists():
        subprocess.run(
            ["git", "-C", str(source), "sparse-checkout", "set", "--no-cone", *[f"/{f}/" for f in folders]],
            check=True,
        )
    if out.exists() and "--all" in sys.argv:
        shutil.rmtree(out)
    out.mkdir(parents=True, exist_ok=True)
    families = {**FAMILIES, **{name: (folder, None) for name, folder in MORE.items()}}
    for family, (folder, styles) in families.items():
        target = out / family.replace(" ", "")
        if target.exists():
            continue
        styles = styles or find_files(source, folder)
        target.mkdir()
        for style, (file, axes) in styles.items():
            font = TTFont(source / folder / file)
            if "fvar" in font:
                known = {axis.axisTag for axis in font["fvar"].axes}
                font = instantiateVariableFont(
                    font, {tag: value for tag, value in axes.items() if tag in known}
                )
            without_hinting(font)
            set_names(font, family, style)
            name = f"{family.replace(' ', '')}-{STYLE_NAMES[style].replace(' ', '')}.ttf"
            font.save(target / name)
        licence = licence_of(source / licence_folder(family, folder))
        if licence is not None:
            shutil.copy(licence, target / licence.name)
        else:
            # Some folders only have the licence inside the font (copyright, licence, its URL).
            names = TTFont(source / folder / next(iter(styles.values()))[0])["name"]
            parts = [names.getDebugName(name_id) for name_id in (0, 13, 14)]
            if not parts[1]:
                sys.exit(f"No licence for {family} in {folder}")
            (target / "LICENSE.txt").write_text("\n\n".join(p for p in parts if p) + "\n")
        print(f"{family}: {', '.join(STYLE_NAMES[style] for style in styles)}")


if __name__ == "__main__":
    main()
