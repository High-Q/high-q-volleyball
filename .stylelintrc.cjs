/**
 * High Q monorepo root stylelint config.
 *
 * 主な目的:
 * - admin / reservation の .vue <style> ブロックと src 配下の .css で、HQ デザイントークン
 *   (var(--hq-*)) を経ない生 hex / 名前付きカラー (#311) と色関数 (#412) を error として止める。
 *   トークン同士を混ぜる color-mix() は許可する (中に書く生の色は hex / 色名ルールで止まる)。
 * - 検知しないもの:
 *   - テンプレート属性の色 (SVG の stroke 等) → ESLint の vue/no-restricted-static-attribute で検知
 *   - 生の px・rem → 大半がテンプレートの Tailwind 任意値で stylelint から見えず、<style> 側も
 *     部品固有の寸法がほとんどで余白トークンに置き換えられないため検知しない (#412)
 *
 * .vue は postcss-html、.css は標準の CSS として解析する (overrides で分ける)。
 * LP (apps/lp) は #310 (Vuetify 剥がし) 完了まで対象外。
 */
module.exports = {
  extends: ["stylelint-config-standard", "stylelint-config-recommended-vue"],
  overrides: [{ files: ["**/*.vue"], customSyntax: "postcss-html" }],
  rules: {
    // ===== HQ デザイントークン経ない生カラーリテラル禁止 =====
    "color-no-hex": true,
    "color-named": "never",
    "function-disallowed-list": [
      ["rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color"],
    ],

    // ===== Tailwind の at-rule (style.css の @tailwind 等) は許可 =====
    "at-rule-no-unknown": [
      true,
      { ignoreAtRules: ["tailwind", "apply", "layer", "config", "screen"] },
    ],

    // ===== 既存コード対応で緩める stylistic rule =====
    "no-empty-source": null,
    "no-descending-specificity": null,
    "selector-class-pattern": null,
    "custom-property-pattern": null,
    "declaration-empty-line-before": null,
    "rule-empty-line-before": null,
    "comment-empty-line-before": null,
    "media-feature-range-notation": null,
    "alpha-value-notation": null,
    "color-function-notation": null,
    "shorthand-property-no-redundant-values": null,
    "declaration-block-no-redundant-longhand-properties": null,
    "value-keyword-case": null,
    "length-zero-no-unit": null,
    "function-name-case": null,
    "no-duplicate-selectors": null,
    "block-no-empty": null,
    "color-function-alias-notation": null,
    "property-no-vendor-prefix": null,
    "no-invalid-position-declaration": null,
    "media-feature-name-no-vendor-prefix": null,
    "value-no-vendor-prefix": null,
    "selector-no-vendor-prefix": null,
    "at-rule-no-vendor-prefix": null,
    "import-notation": null,
    "keyframes-name-pattern": null,
    "at-rule-empty-line-before": null,
    "declaration-block-single-line-max-declarations": null,
    "number-max-precision": null,
    "hue-degree-notation": null,
    "font-family-no-missing-generic-family-keyword": null,
    "font-family-name-quotes": null,
    "no-duplicate-at-import-rules": null,
    "media-feature-name-value-no-unknown": null,
  },
  ignoreFiles: [
    "**/dist/**",
    "**/node_modules/**",
    "**/coverage/**",
    "apps/lp/**", // LP は #310 完了まで対象外
    "packages/**",
  ],
};
