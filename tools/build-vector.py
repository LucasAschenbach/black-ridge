"""Build the all-caps Black Ridge Vector face with uv run tools/build-vector.py."""
# /// script
# dependencies = ["fonttools==4.69.1", "brotli"]
# ///
from pathlib import Path
from xml.etree import ElementTree
from string import ascii_uppercase
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path
from fontTools.agl import UV2AGL
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString

root = Path(__file__).resolve().parents[1]
logo = ElementTree.parse(root / "docs/wordmarks/vector.svg")
# Cap height 100. Preserve the approved logo outlines and advances.
forms = {
    char: (width, path.get("d"))
    for char, width, path in zip("BLACKRIDGE", [103,95,118,99,108,105,25,106,106,95],
                                 logo.iterfind(".//{*}path"), strict=True)
}
forms.update({
    "F": (95, "M0 0H96L85 22H25V42H85V63H25V100H0Z"),
    "H": (104, "M0 0H25V39H79V0H104V100H79V61H25V100H0Z"),
    "J": (89, "M64 0H89V69Q89 100 57 100H0V78H53Q64 78 64 65Z"),
    "M": (128, "M0 0H33L64 58L95 0H128V100H104V34L73 90H55L24 34V100H0Z"),
    "N": (108, "M0 0H28L84 65V0H108V100H80L24 35V100H0Z"),
    "O": (110, "M33 0H77Q110 0 110 32V68Q110 100 77 100H33Q0 100 0 68V32Q0 0 33 0ZM37 22Q25 22 25 35V65Q25 78 37 78H73Q85 78 85 65V35Q85 22 73 22Z"),
    "P": (102, "M0 0H73Q102 0 102 27V44Q102 71 73 71H25V100H0ZM25 21V50H68Q78 50 78 39V32Q78 21 68 21Z"),
    "Q": (112, "M33 0H77Q110 0 110 32V68Q110 82 102 90L114 103H85L82 100H33Q0 100 0 68V32Q0 0 33 0ZM37 22Q25 22 25 35V65Q25 78 37 78H63L46 59H74L85 71V35Q85 22 73 22Z"),
    "S": (99, "M28 0H99L88 21H33Q24 21 24 30Q24 39 33 39H70Q99 39 99 65V73Q99 100 70 100H0L11 79H66Q75 79 75 70Q75 60 66 60H28Q0 60 0 34V27Q0 0 28 0Z"),
    "T": (99, "M0 0H101L90 22H62V100H37V22H0Z"),
    "U": (106, "M0 0H25V65Q25 78 37 78H69Q81 78 81 65V0H106V68Q106 100 73 100H33Q0 100 0 68Z"),
    "V": (114, "M0 0H28L57 74L86 0H114L71 100H43Z"),
    "W": (150, "M0 0H26L43 69L64 0H86L107 69L124 0H150L122 100H94L75 39L56 100H28Z"),
    "X": (111, "M0 0H31L56 32L81 0H111L71 49L112 100H81L55 66L29 100H-1L40 49Z"),
    "Y": (111, "M0 0H30L56 40L82 0H111L68 61V100H43V61Z"),
    "Z": (99, "M0 0H99V20L37 79H99L88 100H0V80L62 21H0Z"),
    "0": (89, "M31 0H58Q89 0 89 32V68Q89 100 58 100H31Q0 100 0 68V32Q0 0 31 0ZM35 21Q24 21 24 34V66Q24 79 35 79H54Q65 79 65 66V34Q65 21 54 21Z"),
    "1": (54, "M0 17L31 0H54V100H29V26L0 42Z"),
    "2": (89, "M0 0H61Q89 0 89 26V34Q89 55 67 59L32 66Q24 67 24 75V79H89V100H0V71Q0 50 23 46L57 39Q65 38 65 30Q65 21 56 21H0Z"),
    "3": (88, "M0 0H60Q87 0 87 25V31Q87 44 76 49Q88 53 88 68V75Q88 100 60 100H0V79H54Q64 79 64 69Q64 59 54 59H21L31 39H54Q63 39 63 30T54 21H0Z"),
    "4": (94, "M0 59L46 0H79V58H94V78H79V100H55V78H0ZM26 58H55V21Z"),
    "5": (88, "M0 0H88L77 21H24V38H60Q88 38 88 64V74Q88 100 60 100H0V79H54Q64 79 64 69Q64 58 54 58H0Z"),
    "6": (89, "M31 0H86L76 21H35Q24 21 24 33V38H61Q89 38 89 64V74Q89 100 61 100H30Q0 100 0 69V32Q0 0 31 0ZM24 58V68Q24 80 35 80H55Q65 80 65 69Q65 58 55 58Z"),
    "7": (88, "M0 0H88V19L43 100H15L60 22H0Z"),
    "8": (90, "M27 0H63Q89 0 89 25V31Q89 44 78 49Q90 54 90 68V75Q90 100 63 100H27Q0 100 0 75V68Q0 54 12 49Q1 44 1 31V25Q1 0 27 0ZM34 20Q24 20 24 30T34 40H56Q66 40 66 30T56 20ZM34 59Q24 59 24 70T34 80H56Q66 80 66 70T56 59Z"),
    "9": (89, "M58 100H3L13 79H54Q65 79 65 67V62H28Q0 62 0 36V26Q0 0 28 0H59Q89 0 89 31V68Q89 100 58 100ZM65 42V32Q65 20 54 20H34Q24 20 24 31Q24 42 34 42Z"),
    " ": (22, ""), "-": (53, "M0 41H53V60H0Z"), "/": (63, "M0 103L41 -3H63L22 103Z"),
    "+": (72, "M0 40H26V14H46V40H72V60H46V86H26V60H0Z"),
    ".": (22, "M0 78H22V100H0Z"), ":": (22, "M0 18H22V40H0ZM0 69H22V91H0Z"),
    "!": (25, "M0 0H25L22 67H3ZM1 78H24V100H1Z"),
    "?": (79, "M0 0H52Q79 0 79 25V31Q79 50 55 56Q45 58 45 67H21Q21 44 43 39Q55 36 55 29Q55 21 46 21H0ZM21 78H45V100H21Z"),
})
assert set(ascii_uppercase).issubset(forms)
fb = FontBuilder(1000, isTTF=True)
metrics, glyphs, cmap = {}, {}, {}
for char, (width, path) in [(None, (80, "M0 0H80V100H0ZM10 10V90H70V10Z")), *forms.items()]:
    name = UV2AGL[ord(char)] if char else ".notdef"
    if char:
        cmap[ord(char)] = cmap[ord(char.lower())] = name
    pen = TTGlyphPen(None)
    parse_path(path, TransformPen(pen, (8,0,0,-8,40,800)))
    glyphs[name] = pen.glyph()
    metrics[name] = ((width + 10) * 8, min((x for x,y in glyphs[name].coordinates), default=0))
fb.setupGlyphOrder(list(glyphs))
fb.setupCharacterMap(cmap)
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics(metrics)
fb.setupHorizontalHeader(ascent=900, descent=-100)
fb.setupNameTable(dict(familyName="Black Ridge Vector", styleName="Regular",
                       fullName="Black Ridge Vector", psName="BlackRidgeVector",
                       uniqueFontIdentifier="BlackRidgeVector-1.0", version="Version 1.0"))
fb.setupOS2(sTypoAscender=900, sTypoDescender=-100, usWinAscent=900, usWinDescent=100,
            sCapHeight=800, sxHeight=800, fsSelection=64)
fb.setupPost()
# The long foot of the logo L tucks under an A. Keep it clear of upright stems.
addOpenTypeFeaturesFromString(fb.font, """
    feature kern {
        pos L A -80;
        pos L [T V W Y] -140;
        pos [T V Y] A -136;
        pos A [T V Y] -136;
        pos A W -104;
        pos W A -104;
        pos [P F] A -96;
        pos [R K] [O C G] -32;
    } kern;
""")
fb.font.recalcTimestamp = False
fb.font["head"].created = fb.font["head"].modified = 3880051200
fb.save(root / "docs/wordmarks/BlackRidgeVector.ttf")
fb.font.flavor = "woff2"
fb.save(root / "public/fonts/black-ridge-vector.woff2")

# GitHub strips webfonts from Markdown. Use the same outlines for the README.
def readme_title(title, hero=False):
    x = 236 if hero else 174
    parts = []
    if hero:
        mark = ElementTree.parse(root / "public/ridge-mark.svg").find("{*}path")
        parts.append(f'<path fill="#ff8326" transform="scale(2.65)" d="{mark.get("d")}"/>')
    else:
        parts.append('<path fill="#ff8326" d="M0 100L45 0H68L23 100ZM36 100L81 0H104L59 100ZM72 100L117 0H140L95 100Z"/>')
    previous = ""
    for char in title.upper():
        width, path = forms[char]
        x += {"LA": -10, "VA": -17, "AT": -17, "TA": -17}.get(previous + char, 0)
        if path:
            parts.append(f'<path transform="translate({x})" d="{path}"/>')
        x += width + 10
        previous = char
    slug = title.lower().replace(" ", "-")
    lines = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -4 {x} 118" fill-rule="evenodd">',
        f'<title>{title}</title>',
        '<style>svg{fill:#191f26}@media(prefers-color-scheme:dark){svg{fill:#f6f6f3}}</style>',
        *parts, '</svg>', ''
    ]
    (root / f"docs/images/{slug}.svg").write_text("\n".join(lines))


readme_title("Black Ridge", hero=True)
for title in ("Play on a phone", "Private matches", "Controls", "Quick start", "Under the hood"):
    readme_title(title)
