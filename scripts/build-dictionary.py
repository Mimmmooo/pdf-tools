#!/usr/bin/env python3
"""Build the dictionary that ships with PDF Studio (src-tauri/dictionary).

Usage:
    mkdir data && cd data
    curl -L -o oewn.xml.gz https://en-word.net/static/english-wordnet-2025.xml.gz
    curl -L -o bnwikt.xml.bz2 https://dumps.wikimedia.org/bnwiktionary/latest/bnwiktionary-latest-pages-articles.xml.bz2
    base=https://huggingface.co/datasets/cluesurf/wiktionary-english/resolve/main/base/string
    curl -L -O $base/english.jsonl -O $base/bengali.jsonl
    curl -L -O https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/bn/bn_full.txt
    cd .. && python3 scripts/build-dictionary.py build data

Sources, all open data (see THIRD_PARTY_NOTICES.md):
    Open English WordNet   English meanings, examples and synonyms
    English Wiktionary     English meanings, pronunciations, forms, Bangla translations, and the
                           English meanings of Bangla words
    Bangla Wiktionary      Bangla meanings of English and Bangla words

Meanings that no source has in Bangla, and common Bangla words that no source has at all
(bn_full.txt counts words in subtitles), are translated by IndicTrans2 and marked as such. That
takes hours and is kept in data/translations*.jsonl, so it is only done for new text:

    pip install ctranslate2 sentencepiece
    # data/model: the files of en-indic-200m-ct2/ctranslate2_model from
    # https://huggingface.co/adalat-ai/ct2-rotary-indictrans2-en-indic-dist-200M
    # data/model-bn-en: the same from indic-en-200m-ct2 of ct2-rotary-indictrans2-indic-en-dist-200M
    python3 scripts/build-dictionary.py translate data
    python3 scripts/build-dictionary.py build data

src/lib/dictionary/entries.ts describes the files and the fields of an entry.
"""

import bz2
import gzip
import html
import io
import json
import re
import sys
import unicodedata
import xml.etree.ElementTree as ElementTree
from collections import Counter, defaultdict
from pathlib import Path

WORD_FORMS = Path(__file__).resolve().parent.parent / "src" / "lib" / "dictionary" / "wordForms.ts"
OUT = Path(__file__).resolve().parent.parent / "src-tauri" / "dictionary"

BENGALI = re.compile(r"[\u0980-\u09ff]")
MAX_SENSES = 8
MAX_WORDS = 8
MAX_MEANING = 240
MAX_EXAMPLE = 110
# Meanings translated into Bangla for every word: those the app shows at first.
TRANSLATED_SENSES = 3
BLOCK_SIZE = 96_000


def word_key(text):
    """The same as `wordKey` in src/lib/dictionary/wordForms.ts."""
    text = unicodedata.normalize("NFKC", text).lower()
    text = re.sub("[\u2018\u2019\u02bc`]", "'", text)
    text = re.sub("[\u2010-\u2015]", "-", text)
    text = re.sub(r"\s+", " ", text).strip()
    if BENGALI.search(text):
        return re.sub("[\u200c\u200d]", "", text)
    text = re.sub("[\u0300-\u036f]", "", unicodedata.normalize("NFD", text))
    return unicodedata.normalize("NFC", text)


class Word:
    """Everything the sources say about one key."""

    __slots__ = (
        "written", "ipa", "wordnet", "wiktionary", "bangla", "human", "similar", "forms", "rare_forms", "idiom",
    )

    def __init__(self):
        self.written = {}  # spelling: times seen
        self.ipa = {}  # part of speech: pronunciation
        self.wordnet = {}  # part of speech: [(meaning, example)]
        self.wiktionary = {}  # part of speech: [(meaning, example, rare)]
        self.bangla = []  # [(part of speech, [Bangla words])]
        self.human = []  # [(part of speech, Bangla meaning, example)]
        self.similar = []  # English: [(part of speech, word)], Bangla: [word]
        self.forms = []
        self.rare_forms = []
        self.idiom = False


# ---------------------------------------------------------------- English Wiktionary

INFLECTION = (
    r"plural|singular|simple past(?: tense)?|past tense|past participle|past|present participle"
    r"|gerund|third-person singular[\w ]*|second-person singular[\w ]*|first-person singular[\w ]*"
    r"|comparative(?: form)?|superlative(?: form)?|inflection|possessive case|genitive"
)
SPELLING = (
    r"(?:[\w-]+ )*(?:alternative|obsolete|archaic|dated|rare|nonstandard|informal|standard|british|american"
    r"|commonwealth|oxford british|eye dialect|pronunciation)"
    r"(?:[\w,\- ]*?)(?:form|spelling|letter-case form|capitalization|typography)|misspelling|alternative form"
)
SHORT = r"abbreviation|initialism|acronym|contraction|clipping|ellipsis|synonym|short for|diminutive"
FORM_OF = re.compile(
    rf"^(?:\([^)]*\) )?(?P<kind>(?P<inflection>(?:{INFLECTION})(?:(?:,| and|/| or)+ ?(?:{INFLECTION}))*)"
    rf"|(?P<spelling>{SPELLING})|(?P<short>{SHORT})) of (?P<base>[^.:;,()“”\[\]]+)",
    re.IGNORECASE,
)
RARE = {"obsolete", "archaic", "dated", "rare", "historical", "nonce-word", "dialectal", "nonstandard"}
ROLES = {
    "proper-noun": "name", "name": "name", "adverb": "adverb", "adjective": "adjective",
    "numeral": "number", "number": "number", "prepositional-phrase": "phrase", "proverb": "proverb",
}
SKIPPED_ROLES = {
    "character", "letter", "symbol", "suffix", "prefix", "affix", "infix", "interfix", "circumfix",
    "combining-form", "diacritical-mark", "punctuation-mark", "romanization",
}
RARE_FORM = re.compile("obsolete|archaic|dated|rare|nonstandard|eye dialect|pronunciation|misspelling|informal", re.I)
WANTED = re.compile(r"^[a-z0-9'.&][a-z0-9 '\-./&,!?+]*$")


def tidy(text):
    """A meaning on one line, without notes about its history, and not too long."""
    text = re.sub(r"\s*\[(?:[^\[\]]*(?:attest|century|from|until|c\.)[^\[\]]*)\]", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > MAX_MEANING:
        cut = max(text.rfind(mark, 60, MAX_MEANING) for mark in (". ", "; "))
        text = text[: cut + 1] if cut > 0 else text[:MAX_MEANING].rsplit(" ", 1)[0] + "…"
    return text


def example_of(sense):
    for example in sense.get("examples", []):
        text = re.sub(r"\s+", " ", example.get("text") or "").strip()
        if 12 <= len(text) <= MAX_EXAMPLE and "[" not in text and "/" not in text:
            return text
    return None


def ipa_of(record):
    sounds = [s for s in record.get("pronunciations", []) if s.get("system") == "ipa" and s.get("text")]
    if not sounds:
        return None
    usual = [s for s in sounds if s.get("accent") in (None, "RP", "UK", "Received-Pronunciation")]
    return "/" + (usual or sounds)[0]["text"].strip("/[] ") + "/"


def add_pronunciation(word, role, ipa):
    if ipa:
        word.ipa.setdefault(role, ipa)


def pronunciation(word, roles):
    """The pronunciation as the part of speech that is shown first."""
    return next((word.ipa[role] for role in roles if role in word.ipa), None) or next(iter(word.ipa.values()))


def all_senses(record):
    for sense in record.get("senses", []):
        if sense.get("text"):
            yield sense
        for inner in sense.get("senses", []):
            if inner.get("text"):
                yield inner


def bangla_word(text):
    """One Bangla word or short phrase from a translation, or None."""
    text = unicodedata.normalize("NFC", re.sub(r"\([^)]*\)|[\u200c\u200d]", "", text or ""))
    text = re.sub(r"\s+", " ", text).strip(" ,;।.-–—")
    if not BENGALI.search(text) or re.search(r"[A-Za-z\u0900-\u0963|{}\[\]=<>]", text):
        return None
    return text if len(text) <= 40 else None


def read_english_wiktionary(path, words, reverse):
    with open(path, encoding="utf-8") as lines:
        for line in lines:
            record = json.loads(line)
            role = record.get("role")
            text = record["string"]
            key = word_key(text)
            if role in SKIPPED_ROLES or not WANTED.match(key) or len(key) > 60 or not re.search("[a-z]", key):
                continue
            role = ROLES.get(role, (role or "").replace("-", " "))
            word = words[key]
            word.written[text] = word.written.get(text, 0) + 1
            add_pronunciation(word, role, ipa_of(record))
            senses = word.wiktionary.setdefault(role, [])
            for sense in all_senses(record):
                meaning = tidy(sense["text"])
                tags = {str(tag).lower() for tag in sense.get("tags", [])}
                form = FORM_OF.match(meaning)
                if form and not form["short"]:
                    base = word_key(form["base"])
                    forms = word.rare_forms if RARE & tags or RARE_FORM.search(form["kind"]) else word.forms
                    if base != key and base not in forms:
                        forms.append(base)
                    continue
                if meaning.endswith(":") or meaning.startswith("Used other than figuratively"):
                    continue  # the heading of a group of meanings, or no meaning
                word.idiom = word.idiom or "idiomatic" in tags
                if len(senses) < 12 and meaning:
                    rare = bool(RARE & tags)
                    senses.append((meaning, example_of(sense), rare))
            for group in record.get("translations", []):
                found = []
                for item in group.get("items", []):
                    if item.get("language") in ("bengali", "bn"):
                        translated = bangla_word(item.get("word"))
                        if translated and translated not in found:
                            found.append(translated)
                if found:
                    word.bangla.append((role, found))
                    for translated in found:
                        reverse[translated].append((role, text, [w for w in found if w != translated]))


# ---------------------------------------------------------------- WordNet

WORDNET_ROLES = {"n": "noun", "v": "verb", "a": "adjective", "s": "adjective", "r": "adverb"}


def read_wordnet(path, words):
    entries, synsets = [], {}
    with gzip.open(path) as source:
        for _, node in ElementTree.iterparse(source):
            if node.tag == "LexicalEntry":
                lemma = node.find("Lemma")
                entries.append((
                    node.get("id"), lemma.get("writtenForm"), WORDNET_ROLES[lemma.get("partOfSpeech")],
                    [sense.get("synset") for sense in node.findall("Sense")],
                    [form.get("writtenForm") for form in node.findall("Form")],
                    [sound.text for sound in lemma.findall("Pronunciation") if sound.text],
                ))
                node.clear()
            elif node.tag == "Synset":
                example = next(
                    (e.text for e in node.findall("Example") if e.text and 12 <= len(e.text) <= MAX_EXAMPLE), None
                )
                synsets[node.get("id")] = (
                    tidy(node.findtext("Definition") or ""), example, (node.get("members") or "").split()
                )
                node.clear()
    spelling = {entry[0]: entry[1] for entry in entries}
    for entry_id, text, role, senses, forms, sounds in entries:
        key = word_key(text)
        word = words[key]
        word.written[text] = word.written.get(text, 0) + 1
        # British English comes second, after American.
        add_pronunciation(word, role, f"/{sounds[-1]}/" if sounds else None)
        found = word.wordnet.setdefault(role, [])
        for synset in senses:
            meaning, example, members = synsets[synset]
            found.append((meaning, example))
            if len(found) <= 2:
                for member in members:
                    other = spelling.get(member)
                    if other and member != entry_id and word_key(other) != key and (role, other) not in word.similar:
                        word.similar.append((role, other))
        for form in forms:
            form_key = word_key(form)
            if form_key != key:
                words[form_key].written.setdefault(form, 1)
                if key not in words[form_key].forms:
                    words[form_key].forms.append(key)


# ---------------------------------------------------------------- Bangla Wiktionary

BANGLA_ROLES = {
    "বিশেষ্য": "noun", "নামবাচক বিশেষ্য": "name", "সংজ্ঞাবাচক বিশেষ্য": "name", "ক্রিয়া": "verb",
    "বিশেষণ": "adjective", "ক্রিয়াবিশেষণ": "adverb", "ক্রিয়া বিশেষণ": "adverb", "সর্বনাম": "pronoun",
    "অব্যয়": "particle", "পদান্বয়ী অব্যয়": "preposition", "পদানতি": "preposition", "সংযোজক অব্যয়": "conjunction",
    "সংযোজক": "conjunction", "আবেগসূচক অব্যয়": "interjection", "বিস্ময়সূচক": "interjection", "প্রবাদ": "proverb",
    "বাগধারা": "phrase", "বাক্যাংশ": "phrase", "সংখ্যাবাচক শব্দ": "number", "সংখ্যা": "number",
    "নির্ধারক": "determiner", "নির্দেশক": "determiner", "পদাশ্রিত নির্দেশক": "article", "সংকোচন": "contraction",
}
BANGLA_ROLES = {unicodedata.normalize("NFC", name): role for name, role in BANGLA_ROLES.items()}
LANGUAGE_HEADING = re.compile(r"^==\s*(?:\{\{(?:ভাষা\|)?(\w+)\}\}|([^=\n]+?))\s*==\s*$", re.M)


def plain_wikitext(text):
    """The words of a line of wikitext; templates that are not understood are dropped."""
    text = html.unescape(text)
    text = re.sub(r"<ref[^>]*/>|<ref.*?(?:</ref>|$)|<blockquote.*|<!--.*?-->", "", text, flags=re.S)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\{\{(?:l|m|link|w|gloss|gl|non-gloss|n-g|ng)\|(?:(?:bn|en)\|)?([^{}|]*)[^{}]*\}\}", r"\1", text)
    while re.search(r"\{\{[^{}]*\}\}", text):
        text = re.sub(r"\{\{[^{}]*\}\}", "", text)
    text = re.sub(r"\[\[(?:[^\[\]|]*\|)?([^\[\]|]*)\]\]", r"\1", text)
    text = re.sub(r"\[https?:\S+ ?([^\]]*)\]", r"\1", text)
    text = re.sub(r"'{2,}", "", text)
    return unicodedata.normalize("NFC", re.sub(r"\s+", " ", text)).strip(" ।,;:")


def read_bangla_wiktionary(path, english, bangla):
    page = None
    with bz2.open(path) as packed:
        for line in io.TextIOWrapper(packed, encoding="utf-8"):
            if "<page>" in line:
                page = []
            if page is not None:
                page.append(line)
            if "</page>" in line and page:
                text, page = "".join(page), None
                if "<ns>0</ns>" in text:
                    read_bangla_page(text, english, bangla)


def read_bangla_page(page, english, bangla):
    title = html.unescape(re.search("<title>(.*?)</title>", page)[1])
    body = page[page.find("<text") :]
    headings = list(LANGUAGE_HEADING.finditer(body))
    for index, heading in enumerate(headings):
        language = {"ইংরেজি": "en", "বাংলা": "bn"}.get(heading[2], heading[1])
        key = word_key(title)
        if language == "en" and WANTED.match(key):
            word = english[key]
        elif language == "bn" and BENGALI.search(key):
            word = bangla[key]
        else:
            continue
        end = headings[index + 1].start() if index + 1 < len(headings) else len(body)
        role = None
        for line in body[heading.end() : end].split("\n"):
            section = re.match(r"^===+\s*(.+?)\s*[০-৯0-9]*\s*===+\s*$", line)
            if section:
                role = BANGLA_ROLES.get(unicodedata.normalize("NFC", section[1]))
                continue
            sounds = re.search(r"\{\{(?:আধ্বব|IPA)\|\w+\|/([^/|}]+)/", line)
            if sounds and not word.ipa:
                word.ipa[role] = f"/{sounds[1]}/"
            if role and re.match(r"^#+[^:*#]", line):
                add_bangla_meaning(word, role, plain_wikitext(line.lstrip("# ")), language)
        word.written.setdefault(title, 1)


def add_bangla_meaning(word, role, meaning, language):
    if not meaning or not BENGALI.search(meaning) or re.search("[{}|=<>]", meaning):
        return
    pieces = [piece.strip() for piece in re.split("[,;/]", meaning)]
    if language == "en" and all(bangla_word(piece) and len(piece.split()) <= 3 for piece in pieces if piece):
        word.bangla.insert(
            sum(1 for other in word.bangla if other[0] == "*" + role), ("*" + role, [p for p in pieces if p])
        )
    elif len(meaning) > 3:
        word.human.append((role, tidy(meaning)))


# ---------------------------------------------------------------- Bangla words

def read_bengali_words(path, bangla, english_of):
    with open(path, encoding="utf-8") as lines:
        for line in lines:
            record = json.loads(line)
            role = record.get("role")
            key = word_key(record["string"])
            if role in SKIPPED_ROLES or not BENGALI.search(key) or len(key) > 50 or key[0] == "-":
                continue
            role = ROLES.get(role, (role or "").replace("-", " "))
            word = bangla[key]
            word.written.setdefault(record["string"], 1)
            add_pronunciation(word, role, ipa_of(record))
            senses = word.wiktionary.setdefault(role, [])
            for sense in all_senses(record):
                meaning = tidy(sense["text"])
                # "genitive of বাংলাদেশ (baṅladeś)"
                form = re.match(
                    r"^[^\u0980-\u09ff.;]*\bof ([\u0980-\u09ff][\u0980-\u09ff \u200c\u200d-]*)(?:\([^)]*\))?\W*$", meaning
                )
                if form:
                    base = word_key(form[1])
                    if base != key and base not in word.forms:
                        word.forms.append(base)
                    continue
                if meaning and len(senses) < 10:
                    senses.append((meaning, None, bool(RARE & {str(t).lower() for t in sense.get("tags", [])})))
                    for piece in re.split("[,;]", re.sub(r"\([^)]*\)", "", meaning)):
                        piece = word_key(re.sub(r"^\s*(?:to|a|an|the) ", "", piece.strip(" .")))
                        if piece and len(piece.split()) <= 3:
                            english_of[piece].append((role, record["string"]))
            for form in record.get("inflections", []):
                for text in re.split("[/,]", form.get("text") or ""):
                    form_key = word_key(re.sub(r"\([^)]*\)", "", text))
                    if BENGALI.search(form_key) and form_key != key and " " not in form_key:
                        forms = bangla[form_key].forms
                        if key not in forms and len(forms) < 2:
                            forms.append(key)


# ---------------------------------------------------------------- Putting it together

# Words that hold sentences together: their grammar meaning comes first, and WordNet lacks it.
CLOSED = ("article", "determiner", "pronoun", "preposition", "conjunction", "particle", "contraction")
AUXILIARIES = set("can could will would shall should may might must ought".split())


def ordered_senses(key, word):
    """[(part of speech, English meaning, example)], the most useful first."""
    roles = {}
    for role in [*word.wordnet, *word.wiktionary]:
        wordnet = word.wordnet.get(role, [])
        wiktionary = word.wiktionary.get(role, [])
        if key in AUXILIARIES or role in CLOSED:
            wordnet = []
        usual = [s[:2] for s in wiktionary if not s[2]]
        senses = wordnet[:6] if wordnet else (usual or [s[:2] for s in wiktionary])[:6]
        if word.idiom and usual:
            # "Kick the bucket": "to die" says more than the general definition in WordNet.
            senses = (usual + wordnet)[:6]
        elif 0 < len(wordnet) < 2:
            # A single meaning in WordNet may be a special one.
            senses = senses + usual[:1]
        if senses:
            roles[role] = senses
    wiktionary_order = list(word.wiktionary)

    def rank(role):
        order = wiktionary_order.index(role) if role in wiktionary_order else 99
        first = 0 if role in CLOSED or (key in AUXILIARIES and role == "verb") else 2 if role == "name" else 1
        return first, -len(word.wordnet.get(role, [])), order

    # When WordNet has the word, parts of speech that only Wiktionary has are unusual uses.
    usual_roles = [r for r in roles if r in word.wordnet or rank(r)[0] == 0] or list(roles)
    stem = re.escape(key.split(" ")[0][: max(3, len(key.split(" ")[0]) - 3)])
    result, seen = [], set()
    for group in (usual_roles, [role for role in roles if role not in usual_roles]):
        queues = [(role, list(roles[role])) for role in sorted(group, key=rank)]
        # The first two meanings of the main part of speech, then every other part in turn.
        while any(senses for _, senses in queues):
            for place, (role, senses) in enumerate(queues):
                for _ in range(2 if place == 0 else 1):
                    if not senses:
                        continue
                    meaning, example = senses.pop(0)
                    if meaning.lower() in seen or ((result or word.forms) and re.match("A .*surname", meaning)):
                        continue
                    seen.add(meaning.lower())
                    # WordNet's examples can be about another word with the same meaning.
                    if example and not re.search(rf"\b{stem}", word_key(example)):
                        example = None
                    result.append((role, meaning, example))
    return result[:MAX_SENSES]


def bangla_words(word, roles, key, english_of, usual=None):
    """Bangla words for an English word: first two of every meaning, then the rest. `usual` puts
    the words people use today first."""
    order = {role: index for index, role in enumerate(dict.fromkeys(roles))}
    groups = sorted(word.bangla, key=lambda g: (order.get(g[0].lstrip("*"), 9), g[0].startswith("*")))
    result = []
    for depth in ((0, 2), (2, MAX_WORDS)):
        for _, found in groups:
            for text in found[slice(*depth)]:
                if text not in result:
                    result.append(text)
    if len(result) < 3:
        for role, text in english_of.get(key, []):
            if text not in result and (not order or role in order):
                result.append(text)
    if usual:
        result.sort(key=lambda text: usual(key, text))
    return result[:MAX_WORDS]


def word_order(translations):
    """Old and poetic words are common in dictionaries, but not in the translated meanings."""
    counts = Counter()
    for text in translations.values():
        counts.update(re.findall("[\u0980-\u09ff]+", text))

    def order(key, text):
        translated = translations.get(key, "")
        if len(translated) > 2 and (text.startswith(translated) or translated.startswith(text) and len(text) > 2):
            return 0
        rarest = min((counts[part] for part in re.findall("[\u0980-\u09ff]+", text)), default=0)
        return 1 if rarest >= 30 else 2 if rarest >= 3 else 3

    return order


def is_regular(key, base):
    """Forms that `baseForms` in wordForms.ts finds by itself."""
    if key in (base + "ed", base + "ing", base + "'s") or (key == base + "s" and base[-1] != "s"):
        return True
    if base[-1] == "e" and key in (base + "d", base[:-1] + "ing"):
        return True
    if base[-1] == "y" and key in (base[:-1] + "ies", base[:-1] + "ied"):
        return True
    return key == base + "es" and re.search("(?:s|x|z|ch|sh|o)$", base) is not None


def build_english(words, english_of, translations):
    entries = {}
    usual = word_order(translations) if translations else None
    for key, word in words.items():
        senses = ordered_senses(key, word)
        roles = [role for role, _, _ in senses]
        found = bangla_words(word, roles, key, english_of, usual)
        word.forms = word.forms or word.rare_forms
        if not senses and not found and not word.human and word.forms and all(is_regular(key, b) for b in word.forms):
            continue
        entry = {"k": key}
        written = max(word.written, key=lambda text: (word.written[text], text == key)) if word.written else key
        if written != key:
            entry["w"] = written
        if word.ipa:
            entry["i"] = pronunciation(word, roles)
        literal = not found and senses and is_literal(key, word, senses)
        machine = translations.get(best_spelling(key, word)) if literal else None
        if found:
            entry["b"] = found
        elif machine:
            entry["b"], entry["m"] = [machine], 1
        similar = [text for role, text in word.similar if role == roles[0]]
        if similar:
            entry["y"] = similar[:6]
        out = [{"p": role, "b": meaning} for role, meaning in word.human[:4]]
        for role, meaning, example in senses:
            sense = {"p": role, "e": meaning}
            if example:
                sense["x"] = example
            if meaning in translations:
                sense["b"], sense["m"] = translations[meaning], 1
            out.append(sense)
        if out:
            entry["s"] = out
        if word.forms:
            entry["f"] = word.forms[:3]
        if len(entry) > 1 and (out or found or word.forms):
            entries[key] = entry
    return entries


def add_bangla_synonyms(words, english):
    """Other Bangla words for the same English word, where that word has few meanings."""
    for key, word in words.items():
        if len(word.similar) >= 3:
            continue
        for role, senses in word.wiktionary.items():
            glosses = re.split("[,;]", re.sub(r"\([^)]*\)", "", senses[0][0])) if senses else []
            for gloss in glosses[:2]:
                source = english.get(word_key(re.sub(r"^\s*(?:to|a|an|the) ", "", gloss.strip(" ."))))
                if source and 0 < len(source.wordnet.get(role, [])) <= 4:
                    same = [text for other, found in source.bangla if other.lstrip("*") == role for text in found]
                    for text in same[:5]:
                        if text not in word.similar and word_key(text) != key:
                            word.similar.append(text)


def bangla_endings():
    """The endings that the app takes off Bangla words."""
    source = unicodedata.normalize("NFC", WORD_FORMS.read_text(encoding="utf-8"))
    block = re.search(r"BANGLA_ENDINGS[^=]*=(.*?);\n", source, re.S)[1]
    return sorted(set(re.findall("[\u0980-\u09ff]+", block)), key=len, reverse=True)


def finds_bangla(key, known, endings):
    """Whether `baseForms` in wordForms.ts leads from this word to a known one."""
    words = {key}
    for _ in range(4):
        if words & known:
            return True
        words = {w[: -len(e)] for w in words for e in endings if w.endswith(e) and len(w) - len(e) >= 2}
        words = {w for w in words if not w.endswith("\u09cd")}
    return False


def common_bangla(data, known):
    """Bangla words that are used but not known, the most common first."""
    counts = Counter()

    def count(text, times=1):
        for word in re.findall("[\u0981-\u09e3\u200c\u200d]+", unicodedata.normalize("NFC", text)):
            counts[word_key(word)] += times

    with bz2.open(data / "bnwikt.xml.bz2", "rt", encoding="utf-8") as lines:
        for line in lines:
            count(line)
    for text in read_translations(data).values():
        count(text)
    with open(data / "bn_full.txt", encoding="utf-8") as lines:
        for line in lines:
            word, times = line.rsplit(" ", 1)
            count(word, int(times))
    endings = bangla_endings()
    start = re.compile("[\u0985-\u09b9\u09ce\u09dc-\u09df]")
    return [
        word for word, times in counts.most_common()
        if times >= 3 and len(word) > 1 and start.match(word) and not finds_bangla(word, known, endings)
    ]


def build_bangla(words, reverse, machine, english):
    for text, uses in reverse.items():
        key = word_key(text)
        word = words[key]
        word.written.setdefault(text, 1)
        for role, _, similar in uses:
            for other in similar:
                if other not in word.similar and word_key(other) != key:
                    word.similar.append(other)
        if not any(word.wiktionary.values()):
            by_role = defaultdict(list)
            for role, source, _ in uses:
                if source not in by_role[role]:
                    by_role[role].append(source)
            for role, sources in by_role.items():
                word.wiktionary.setdefault(role, []).append((", ".join(sources[:6]), None, False))
    add_bangla_synonyms(words, english)
    entries = {}
    for key, sources in machine.items():
        if key not in words or not (words[key].human or any(words[key].wiktionary.values()) or words[key].forms):
            entries[key] = {"k": key, "s": [{"p": "", "e": ", ".join(sources[:5]), "m": 1}]}
    for key, word in words.items():
        entry = {"k": key}
        if word.ipa:
            entry["i"] = pronunciation(word, word.wiktionary)
        if word.similar:
            entry["y"] = word.similar[:6]
        out = [{"p": role, "b": meaning} for role, meaning in word.human[:5]]
        for role, meaning, example in ordered_senses(key, word):
            out.append({"p": role, "e": meaning, **({"x": example} if example else {})})
        if out:
            entry["s"] = out
        if word.forms:
            entry["f"] = word.forms[:2]
        if out or word.forms or word.similar:
            entries[key] = entry
    return entries


def drop_dead_forms(entries):
    """Forms must lead to a word that is there, and entries must say something."""
    for key in list(entries):
        entry = entries[key]
        if "f" in entry:
            entry["f"] = [base for base in entry["f"] if base in entries]
            if not entry["f"]:
                del entry["f"]
        if not entry.keys() & {"s", "b", "f", "y"}:
            del entries[key]


def write(language, entries):
    OUT.mkdir(parents=True, exist_ok=True)
    index, offset = [], 0

    def pack(value):
        text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
        return gzip.compress(text.encode(), 9, mtime=0)

    # JavaScript compares UTF-16 units, which is the same order as here below U+10000.
    keys = sorted(entries)
    with open(OUT / f"{language}.dict", "wb") as out:
        block, size = [], 0
        for position, key in enumerate(keys):
            block.append(entries[key])
            size += len(json.dumps(entries[key], ensure_ascii=False).encode())
            if size >= BLOCK_SIZE or position == len(keys) - 1:
                packed = pack(block)
                out.write(packed)
                index.append([block[0]["k"], offset, len(packed)])
                offset += len(packed)
                block, size = [], 0
    (OUT / f"{language}.index").write_bytes(pack(index))
    print(f"{language}: {len(keys):,} entries, {offset / 1e6:.1f} MB in {len(index):,} blocks")


def read_all(data):
    english, bangla = defaultdict(Word), defaultdict(Word)
    reverse, english_of = defaultdict(list), defaultdict(list)
    read_wordnet(data / "oewn.xml.gz", english)
    read_english_wiktionary(data / "english.jsonl", english, reverse)
    read_bengali_words(data / "bengali.jsonl", bangla, english_of)
    read_bangla_wiktionary(data / "bnwikt.xml.bz2", english, bangla)
    return english, bangla, reverse, english_of


def read_translations(data, name="translations.jsonl", good=None):
    good = good or good_translation
    translations = {}
    path = data / name
    if path.exists():
        with open(path, encoding="utf-8") as lines:
            for line in lines:
                source, result = json.loads(line)
                if good(source, result):
                    translations[source] = result
    return translations


def good_translation(source, result):
    """Refuse results in another script, and the endless repeats that such models can produce."""
    if not BENGALI.search(result) or re.search(r"[\u0900-\u0963<>]", result):
        return False
    words = result.split()
    repeats = len(words) >= 6 and len(set(words)) < len(words) / 2
    return not repeats and len(result) < 60 + 4 * len(source)


def good_english(source, result):
    """Refuse letters that were only copied, and sentences made up from a single word."""
    return bool(re.fullmatch(r"[A-Za-z][A-Za-z0-9 ,.'()/-]*", result)) and len(result) < 30 + 2 * len(source)


def short_english(text, english):
    """ "The alternative", "It is local" and "READ" as a dictionary writes them."""
    text = re.sub(r"^(?:the one that is|the|it is an?|it is|it's|it has been) (?=\w)", "", text, flags=re.I)
    text = re.sub(r" (?:the|an?)$", "", text)
    first, _, rest = text.partition(" ")
    word = english.get(first.lower())
    if text.isupper() or (word and first[1:].islower() and set(word.wordnet or word.wiktionary) - {"name"}):
        if not (word and word.written.get(first, 0) > word.written.get(first.lower(), 0)):
            return (first.lower() + " " + rest.lower() if text.isupper() else first.lower() + " " + rest).strip()
    return text


def is_literal(key, word, senses):
    """Whether the word itself can be translated. "Kick the bucket" cannot; its meaning can."""
    return " " not in key or (not word.idiom and senses[0][0] == "noun" and bool(word.wordnet))


def to_translate(english):
    """Texts without Bangla, the most useful first: what people look up, and what shows first."""
    wanted = []
    for key, word in english.items():
        senses = ordered_senses(key, word)
        if not senses:
            continue
        weight = sum(map(len, word.wordnet.values())) * 3 + len(word.bangla) * 5 + len(senses) + len(word.similar)
        weight += 5 if word.idiom else 0
        rare = 0 if word.wordnet else 3
        wanted += [(rare + min(place, 1) * 2, -weight, s[1]) for place, s in enumerate(senses[:TRANSLATED_SENSES])]
        if is_literal(key, word, senses):
            # Also with Bangla words: the translation tells which of them is the usual one.
            wanted.append((rare + 1, -weight, best_spelling(key, word)))
    return list(dict.fromkeys(text for _, _, text in sorted(wanted)))


def best_spelling(key, word):
    """The key itself, or the word with the capitals it is usually written with."""
    written = max(word.written, key=lambda text: (word.written[text], text == key)) if word.written else key
    return key if written.lower() == key else written


def translate(data, limit=None):
    english = read_all(data)[0]
    wanted = to_translate(english)
    del english
    translate_texts(data, wanted, limit)
    translate_texts(data, common_bangla(data, built_keys("bn")), limit, to_english=True)


def built_keys(language):
    """The words of the last build that were not translated."""
    packed, keys = (OUT / f"{language}.dict").read_bytes(), set()
    for _, offset, length in json.loads(gzip.decompress((OUT / f"{language}.index").read_bytes())):
        for entry in json.loads(gzip.decompress(packed[offset : offset + length])):
            if "f" in entry or not all("m" in sense for sense in entry.get("s", [])):
                keys.add(entry["k"])
    return keys


def translate_texts(data, wanted, limit=None, to_english=False):
    import ctranslate2
    import sentencepiece

    path = data / ("translations-bn.jsonl" if to_english else "translations.jsonl")
    done = set()
    if path.exists():
        with open(path, encoding="utf-8") as lines:
            done = {json.loads(line)[0] for line in lines}
    wanted = [text for text in wanted if text not in done][:limit]
    print(f"{len(wanted):,} texts to translate, {len(done):,} done", flush=True)
    model = data / ("model-bn-en" if to_english else "model")
    languages = ["ben_Beng", "eng_Latn"] if to_english else ["eng_Latn", "ben_Beng"]
    read, write = (to_devanagari, join_english) if to_english else (split_words, join_pieces)
    translator = ctranslate2.Translator(
        str(model), device="cpu", compute_type="int8", inter_threads=2, intra_threads=4
    )
    pieces = sentencepiece.SentencePieceProcessor(str(model / "vocab" / "model.SRC"))

    def run(texts):
        tokens = [[*languages, *pieces.encode(read(text), out_type=str)] for text in texts]
        results = translator.translate_batch(
            tokens, max_batch_size=2048, batch_type="tokens", beam_size=1,
            max_decoding_length=24 if to_english else 120,
        )
        return [write(result.hypotheses[0]) for result in results]

    with open(path, "a", encoding="utf-8") as out:
        for start in range(0, len(wanted), 2048):
            texts = wanted[start : start + 2048]
            results = dict(zip(texts, run(texts)))
            if to_english:
                # Some single words come out in Hindi, but not when they look like a sentence.
                failed = [text for text in texts if not good_english(text, results[text])]
                results.update(zip(failed, run([text + " \u0964" for text in failed])))
            for text, result in results.items():
                out.write(json.dumps([text, result], ensure_ascii=False) + "\n")
            out.flush()


def split_words(text):
    """Spaces around punctuation, as the model was trained."""
    text = re.sub("[“”]", '"', re.sub("[‘’]", "'", text))
    text = re.sub(r"([^\w\s'\-.])", r" \1 ", text)
    return re.sub(r"\s+", " ", re.sub(r"\.\s*$", " .", text)).strip()


def to_devanagari(text):
    """Bangla as the model reads it; see `join_pieces`."""
    return "".join(chr(ord(c) - 0x80) if "\u0980" <= c <= "\u09e3" else c for c in text)


def join_english(pieces):
    text = re.sub(r"\s+", " ", "".join(pieces).replace("\u2581", " ")).strip(" .")
    return re.sub(r"\s+([,.;:?!)'])", r"\1", text)


def join_pieces(pieces):
    """The model writes every Indian language in Devanagari; Bangla has the same order of letters."""
    text = "".join(pieces).replace("▁", " ").strip()
    text = "".join(chr(ord(c) + 0x80) if "\u0900" <= c <= "\u0963" or "\u0966" <= c <= "\u097f" else c for c in text)
    text = re.sub(r"\s+([,;:।?!)\]%])", r"\1", re.sub(r"([(\[])\s+", r"\1", text))
    return unicodedata.normalize("NFC", re.sub(r"\s+", " ", text)).strip(" ।")


def main():
    if len(sys.argv) < 3 or sys.argv[1] not in ("build", "translate"):
        sys.exit(__doc__)
    data = Path(sys.argv[2])
    if sys.argv[1] == "translate":
        translate(data, int(sys.argv[3]) if len(sys.argv) > 3 else None)
        return
    english, bangla, reverse, english_of = read_all(data)
    entries = build_english(english, english_of, read_translations(data))
    drop_dead_forms(entries)
    write("en", entries)
    # Bangla words that only came up as a translation lead back to their English word.
    machine = defaultdict(list)
    for entry in entries.values():
        if "m" in entry and len(entry["b"][0].split()) <= 2:
            machine[word_key(entry["b"][0])].append(entry.get("w", entry["k"]))
    entries = build_bangla(bangla, reverse, machine, english)
    endings, known = bangla_endings(), {key for key, entry in entries.items() if "m" not in entry.get("s", [{}])[0]}
    for key, meaning in read_translations(data, "translations-bn.jsonl", good_english).items():
        if len(key) <= 3 and len(meaning) <= 3:
            continue  # "প্র" = "Pr" is a piece of a word
        if key not in entries and not finds_bangla(key, known, endings):
            entries[key] = {"k": key, "s": [{"p": "", "e": short_english(meaning, english), "m": 1}]}
    drop_dead_forms(entries)
    write("bn", entries)


if __name__ == "__main__":
    main()
