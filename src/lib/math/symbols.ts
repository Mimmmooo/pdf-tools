export interface SymbolGroup {
  label: string;
  symbols: string;
  /** The ones a formula can be drawn with. */
  formula?: string;
}

/** Signs for formulas and text, in the groups of the symbol picker. */
export const SYMBOL_GROUPS: SymbolGroup[] = [
  {
    label: "Operators",
    symbols: "±∓×÷·∗∘⊕⊗√∛∜∑∏∐∫∬∭∮∂∇∆∞′″°‰",
    formula: "±∓×÷·∗∘⊕⊗√∑∏∐∫∬∭∮∂∇∆∞′″°",
  },
  { label: "Relations", symbols: "=≠≈≡≅∼∝<>≤≥≪≫≺≻⊥∥∠∟∴∵", formula: "=≠≈≡≅∼∝<>≤≥≪≫≺≻⊥∥∠∴∵" },
  {
    label: "Sets and logic",
    symbols: "∈∉∋⊂⊃⊆⊇⊄∪∩∖∅∀∃∄¬∧∨⊻⊤⊢⊨ℕℤℚℝℂℙ",
    formula: "∈∉∋⊂⊃⊆⊇⊄∪∩∖∅∀∃∄¬∧∨⊻⊤⊢⊨ℕℤℚℝℂℙ",
  },
  {
    label: "Greek",
    symbols: "αβγδεζηθικλμνξπρστυφχψωϵϑϕΓΔΘΛΞΠΣΦΨΩ",
    formula: "αβγδεζηθικλμνξπρστυφχψωϵϑϕΓΔΘΛΞΠΣΦΨΩ",
  },
  { label: "Arrows", symbols: "←→↑↓↔↕⇐⇒⇑⇓⇔↦⟶⟵⟹⟺↗↘↙↖", formula: "←→↑↓↔↕⇐⇒⇑⇓⇔↦⟶⟵⟹⟺↗↘↙↖" },
  { label: "Raised and lowered", symbols: "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎" },
  {
    label: "Fractions and more",
    symbols: "½⅓⅔¼¾⅕⅛⅜⅝⅞⌈⌉⌊⌋⟨⟩‖ℏℓ℘ℜℑℵ•★✓✗৳€£©®™",
    formula: "⌈⌉⌊⌋⟨⟩‖ℏℓ℘ℜℑℵ•★✓",
  },
];

/** Ready-made parts of a formula: a label to show and the LaTeX to insert. `□` is what to fill in. */
export interface FormulaPart {
  label: string;
  name: string;
  tex: string;
}

export const FORMULA_GROUPS: Array<{ label: string; parts: FormulaPart[] }> = [
  {
    label: "Structures",
    parts: [
      { label: "a⁄b", name: "Fraction", tex: "\\frac{□}{□}" },
      { label: "x²", name: "Power", tex: "^{□}" },
      { label: "x₁", name: "Index", tex: "_{□}" },
      { label: "√x", name: "Square root", tex: "\\sqrt{□}" },
      { label: "ⁿ√x", name: "Root", tex: "\\sqrt[□]{□}" },
      { label: "∑", name: "Sum", tex: "\\sum_{□}^{□} " },
      { label: "∏", name: "Product", tex: "\\prod_{□}^{□} " },
      { label: "∫", name: "Integral", tex: "\\int_{□}^{□} □\\,dx" },
      { label: "∬", name: "Double integral", tex: "\\iint_{□} □\\,dA" },
      { label: "∮", name: "Closed integral", tex: "\\oint_{□} " },
      { label: "lim", name: "Limit", tex: "\\lim_{□ \\to □} " },
      { label: "d⁄dx", name: "Derivative", tex: "\\frac{d□}{dx}" },
      { label: "∂⁄∂x", name: "Partial derivative", tex: "\\frac{\\partial □}{\\partial x}" },
      { label: "( )", name: "Brackets", tex: "\\left( □ \\right)" },
      { label: "|x|", name: "Absolute value", tex: "\\left| □ \\right|" },
      { label: "ⁿCᵣ", name: "Binomial", tex: "\\binom{□}{□}" },
      { label: "[⋮⋮]", name: "Matrix", tex: "\\begin{bmatrix} □ & □ \\\\ □ & □ \\end{bmatrix}" },
      {
        label: "|⋮⋮|",
        name: "Determinant",
        tex: "\\begin{vmatrix} □ & □ \\\\ □ & □ \\end{vmatrix}",
      },
      { label: "{⋮", name: "Cases", tex: "\\begin{cases} □ & □ \\\\ □ & □ \\end{cases}" },
      { label: "x⃗", name: "Vector", tex: "\\vec{□}" },
      { label: "x̄", name: "Bar", tex: "\\overline{□}" },
      { label: "x̂", name: "Hat", tex: "\\hat{□}" },
      { label: "sin", name: "Sine", tex: "\\sin □" },
      { label: "cos", name: "Cosine", tex: "\\cos □" },
      { label: "tan", name: "Tangent", tex: "\\tan □" },
      { label: "log", name: "Logarithm", tex: "\\log_{□} □" },
      { label: "ln", name: "Natural logarithm", tex: "\\ln □" },
      { label: "abc", name: "Text", tex: "\\text{□}" },
    ],
  },
];

/** The first place to fill in of a formula part, as a range in its text. */
export function firstBlank(tex: string): [number, number] {
  const at = tex.indexOf("□");
  return at < 0 ? [tex.length, tex.length] : [at, at + 1];
}
